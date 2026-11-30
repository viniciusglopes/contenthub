#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Gerador de trilhas instrumentais ORIGINAIS do ContentHub (Vinculo Digital).

Tudo aqui e composto e sintetizado do zero com numpy: nenhum sample, loop ou obra de
terceiros. Cada faixa tem seed fixa, entao rodar de novo gera o mesmo audio.

Uso:
  python3 gerar.py                         # gera as 24 faixas nesta pasta
  python3 gerar.py --so calma-01,epica-02  # so algumas (o catalogo mantem as outras)
  python3 gerar.py --saida /tmp/x --jobs 2 --debug
  python3 gerar.py --amostras DIR          # tambem copia as previas p/ DIR + LEIA.txt

Saidas: <id>.mp3 (faixa inteira, 128k, -16 LUFS, TP <= -1.5 dBTP), previa/<id>.mp3 (10 s,
96k) e src/lib/studio/trilhas-catalog.json.

Estrutura de cada faixa: intro (1-4 compassos) + corpo repetido N vezes + final (1-2
compassos). Tudo que se repete e deterministico por posicao dentro do corpo (humanizacao,
ruido de bateria, melodia), entao a 2a repeticao e identica a 1a inclusive nas caudas de
eco/reverb que vem da repeticao anterior. O loop (loopStartS..loopEndS) e exatamente uma
repeticao do meio, alinhada ao compasso.
"""
import argparse
import datetime
import hashlib
import json
import os
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import time
import unicodedata
import zlib
from concurrent.futures import ProcessPoolExecutor

import numpy as np

SR = 44100
AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ_REPO = os.path.abspath(os.path.join(AQUI, '..', '..'))
CATALOGO = os.path.join(RAIZ_REPO, 'src', 'lib', 'studio', 'trilhas-catalog.json')
ALVO_LUFS = -16.0
ALVO_TP = -1.5
TP_MAX = -1.0
TOL_LU = 0.3          # tolerancia interna (o requisito e 0,5)

# balanco de graves (aplicado sobre o 'vol' de cada faixa): evita grave embolado depois da normalizacao
FATOR_GRAVE = .5
FATOR_TAMBOR = {'bumbo': .6, 'bumbo_suave': .6, 'taiko': .65, 'coracao': .7}

ESTILOS = [
    {"id": "calma", "label": "Calma"},
    {"id": "motivacional", "label": "Motivacional"},
    {"id": "reflexiva", "label": "Reflexiva / fé"},
    {"id": "suspense", "label": "Suspense"},
    {"id": "alegre", "label": "Alegre"},
    {"id": "epica", "label": "Épica / inspiradora"},
]


# ----------------------------------------------------------------------------- utilidades
def hz(m):
    return 440.0 * 2.0 ** ((m - 69) / 12.0)


def rng_de(*chaves):
    d = hashlib.sha256(repr(chaves).encode()).digest()
    return np.random.default_rng(int.from_bytes(d[:8], 'little'))


def hum(*chaves):
    """Numero pseudoaleatorio 0..1 deterministico pela chave (humanizacao periodica)."""
    return (zlib.crc32(repr(chaves).encode()) % 10007) / 10007.0


def frz(p):
    return tuple(sorted((k, tuple(v) if isinstance(v, list) else v) for k, v in p.items()))


def envelope(n, gate_n, atk, rel, dec=None, sus=1.0):
    t = np.arange(n) / SR
    e = np.ones(n) if dec is None else sus + (1.0 - sus) * np.exp(-t / dec)
    na = max(1, min(n, int(atk * SR)))
    e[:na] *= np.sin(0.5 * np.pi * np.arange(na) / na) ** 2
    if gate_n < n:
        tt = t[gate_n:] - t[gate_n]
        e[gate_n:] *= np.exp(-tt * 6.9 / max(rel, 1e-3))
    k = min(n, 64)
    e[-k:] *= np.linspace(1, 0, k)
    return e


def filtro_fft(x, lo=None, hi=None, ordem=2):
    n = len(x)
    X = np.fft.rfft(x)
    fr = np.fft.rfftfreq(n, 1.0 / SR)
    g = np.ones_like(fr)
    if lo:
        g /= np.sqrt(1 + (lo / np.maximum(fr, 1e-3)) ** (2 * ordem))
    if hi:
        g /= np.sqrt(1 + (fr / hi) ** (2 * ordem))
    return np.fft.irfft(X * g, n)


# ----------------------------------------------------------------------------- tabelas de onda
TAB_N = 8192
_k = np.arange(TAB_N) / TAB_N


def _tab(amps):
    w = np.zeros(TAB_N)
    for h, a in enumerate(amps, 1):
        if a:
            w += a * np.sin(2 * np.pi * h * _k)
    w /= np.max(np.abs(w))
    return np.append(w, w[0])


TABS = {
    'pad': _tab([1, .45, .25, .14, .08, .05, .03]),
    'quente': _tab([1, .3, .1, .04]),
    'brilho': _tab([(1.0 / h) * .86 ** (h - 1) for h in range(1, 17)]),
    'serra': _tab([(1.0 / h) * .8 ** (h - 1) for h in range(1, 13)]),
    'escuro': _tab([1, .22, .12, .03, .02]),
    'orgao': _tab([1, .55, .3, 0, .18, 0, 0, .08]),
}
_coro = {}


def tab_coro(f):
    """Vogal 'u' sintetica (formantes graves) para coro discreto, fora da faixa da voz falada."""
    key = round(f, 2)
    if key not in _coro:
        H = max(1, int(5000 / f))
        amps = []
        for h in range(1, H + 1):
            fh = h * f
            a = (1.0 * np.exp(-((fh - 320) / 160) ** 2) + .35 * np.exp(-((fh - 800) / 180) ** 2)
                 + .06 * np.exp(-((fh - 2300) / 300) ** 2) + .02 / h)
            amps.append(a)
        _coro[key] = _tab(amps)
    return _coro[key]


def osc(tab, fase):
    p = (fase % 1.0) * TAB_N
    i = p.astype(np.int64)
    fr = p - i
    return tab[i] + fr * (tab[i + 1] - tab[i])


# ----------------------------------------------------------------------------- instrumentos
def i_pad(f, gate_n, p):
    atk = p.get('atk', .8); rel = p.get('rel', 1.5)
    vozes = p.get('vozes', 3); det = p.get('det', 8.0)
    vib = p.get('vib', 0.0); vhz = p.get('vhz', 5.0)
    n = gate_n + int(rel * SR)
    t = np.arange(n) / SR
    tn = p.get('tab', 'pad')
    tab = tab_coro(f) if tn == 'coro' else TABS[tn]
    out = np.zeros((2, n))
    r = rng_de('pad', round(f, 3), tn, vozes)
    for v in range(vozes):
        x = (v - (vozes - 1) / 2) / ((vozes - 1) / 2) if vozes > 1 else 0.0
        fv = f * 2 ** (det * x / 1200)
        if vib:
            inst = fv * (1 + vib * np.sin(2 * np.pi * vhz * (1 + .07 * v) * t + r.uniform(0, 6.28)))
            fase = np.cumsum(inst) / SR
        else:
            fase = fv * t
        s = osc(tab, fase + r.uniform())
        pan = .5 + .4 * x
        out[0] += s * np.cos(pan * np.pi / 2)
        out[1] += s * np.sin(pan * np.pi / 2)
    out *= envelope(n, gate_n, atk, rel, p.get('dec'), p.get('sus', 1.0)) * (1.2 / vozes)
    return out


def i_pluck(f, gate_n, p):
    dec = p.get('dec', 3.0); bri = p.get('bri', .6); pos = p.get('pos', .18); damp = p.get('damp', .5)
    rel = p.get('rel', .12); abafa = p.get('abafa', True)
    H = max(1, min(p.get('H', 10), int(10000 / f)))
    nat = int(min(6.9 / dec, 6.0) * SR)
    n = min(nat, gate_n + int(rel * SR)) if abafa else nat
    t = np.arange(n) / SR
    s = np.zeros(n); tot = 0.0
    for h in range(1, H + 1):
        a = abs(np.sin(np.pi * h * pos)) / h * bri ** (h - 1)
        if a < 1e-4:
            continue
        d = dec * (1 + damp * (h - 1) ** 1.3)
        s += a * np.exp(-d * t) * np.sin(2 * np.pi * h * f * (1 + .0002 * h) * t)
        tot += a
    s /= tot
    return s * envelope(n, gate_n if abafa else n, p.get('atk', .002), rel)


MODOS = {
    'kalimba': [(1, 1, 1), (2.01, .05, 1.8), (5.95, .18, 5), (9.1, .04, 9)],
    'marimba': [(1, 1, 1), (3.98, .28, 3.2), (9.85, .06, 7)],
    'sino': [(.5, .18, .5), (1, 1, 1), (2.0, .3, 1.4), (2.76, .3, 1.8), (5.4, .12, 2.6), (8.93, .04, 3.5)],
    'glock': [(1, 1, 1), (2.76, .22, 2.5), (5.4, .08, 4)],
    'vibra': [(1, 1, 1), (4.0, .1, 3), (10.0, .02, 6)],
    'caixinha': [(1, 1, 1), (2, .3, 1.5), (3, .12, 2.5), (4.2, .05, 4)],
}


def i_modal(f, gate_n, p):
    dec = p.get('dec', 2.5)
    n = int(min(6.9 / dec, 7.0) * SR)
    if p.get('abafa'):
        n = min(n, gate_n + int(.15 * SR))
    t = np.arange(n) / SR
    s = np.zeros(n); tot = 0.0
    for r, a, dm in MODOS[p['modos']]:
        if r * f > 12000:
            continue
        s += a * np.exp(-dec * dm * t) * np.sin(2 * np.pi * r * f * t)
        tot += a
    s /= tot
    if p.get('trem'):
        s *= 1 + p['trem'] * np.sin(2 * np.pi * 5.5 * t)
    return s * envelope(n, gate_n if p.get('abafa') else n, p.get('atk', .002), .15)


def i_piano(f, gate_n, p):
    """'Piano' aditivo: parciais levemente inarmonicas, 2 cordas por nota, decaimento em 2 estagios."""
    bri = p.get('bri', .55)
    dec0 = p.get('dec', .9) * (f / 262.0) ** .35
    n = min(int(min(7.0 / dec0, 6.0) * SR), gate_n + int(.35 * SR))
    t = np.arange(n) / SR
    H = max(1, min(12, int(8000 / f)))
    B = .00035
    s = np.zeros(n); tot = 0.0
    for h in range(1, H + 1):
        fh = h * f * np.sqrt(1 + B * h * h)
        a = bri ** (h - 1) / h ** .9
        d = dec0 * (1 + .4 * (h - 1))
        env = .7 * np.exp(-d * t) + .3 * np.exp(-d * t / 4)
        if h <= 4:
            w = .5 * (np.sin(2 * np.pi * fh * (1 + .0004) * t) + np.sin(2 * np.pi * fh * (1 - .0004) * t))
        else:
            w = np.sin(2 * np.pi * fh * t)
        s += a * env * w
        tot += a
    s /= tot
    return s * envelope(n, gate_n, .003, .3)


def i_rhodes(f, gate_n, p):
    dec = p.get('dec', 1.0)
    n = min(int(min(6.9 / dec, 6.0) * SR), gate_n + int(.3 * SR))
    t = np.arange(n) / SR
    ind = p.get('ind', 1.6) * np.exp(-t * 4) + .25
    s = np.sin(2 * np.pi * f * t + ind * np.sin(2 * np.pi * f * t)) * np.exp(-dec * t)
    s += .12 * np.sin(4 * np.pi * f * t) * np.exp(-2 * dec * t)
    return s / 1.12 * envelope(n, gate_n, .003, .3)


def i_metal(f, gate_n, p):
    """Metais por serra 'filtrada': o brilho (numero efetivo de harmonicos) segue um envelope."""
    atk = p.get('atk', .25); rel = p.get('rel', .5); bmax = p.get('bri', .75); bsus = p.get('bsus', .5)
    n = gate_n + int(rel * SR)
    t = np.arange(n) / SR
    H = max(1, min(12, int(7000 / f)))
    sobe = 1 - np.exp(-t / max(atk * .5, 1e-3))
    b = .12 + (bsus + (bmax - bsus) * np.exp(-t / .8) - .12) * sobe
    out = np.zeros((2, n))
    tot = sum(1.0 / h for h in range(1, H + 1))
    for v, (c, pan) in enumerate(((-6, .3), (6, .7))):
        fv = f * 2 ** (c / 1200)
        vd = .0018 * np.clip((t - .35) / .4, 0, 1)
        fase = np.cumsum(fv * (1 + vd * np.sin(2 * np.pi * (5.0 + .3 * v) * t))) / SR
        s = np.zeros(n)
        bp = np.ones(n)
        for h in range(1, H + 1):
            s += bp / h * np.sin(2 * np.pi * h * fase)
            bp = bp * b
        out[0] += s * np.cos(pan * np.pi / 2)
        out[1] += s * np.sin(pan * np.pi / 2)
    return out / tot * envelope(n, gate_n, atk, rel) * .9


def i_baixo(f, gate_n, p):
    tipo = p.get('tipo', 'sub'); rel = p.get('rel', .08)
    if tipo == 'sub':
        n = gate_n + int(rel * SR); t = np.arange(n) / SR
        s = np.sin(2 * np.pi * f * t) + .15 * np.sin(4 * np.pi * f * t) + .04 * np.sin(6 * np.pi * f * t)
        return s / 1.19 * envelope(n, gate_n, .008, rel, p.get('dec'), p.get('sus', .8) if p.get('dec') else 1.0)
    if tipo == 'redondo':
        dec = p.get('dec', 1.4)
        n = min(int(min(6.9 / dec, 4.0) * SR), gate_n + int(rel * SR)); t = np.arange(n) / SR
        s = (np.sin(2 * np.pi * f * t) + .3 * np.sin(4 * np.pi * f * t) * np.exp(-3 * t)
             + .12 * np.sin(6 * np.pi * f * t) * np.exp(-5 * t))
        return s / 1.42 * np.exp(-dec * t) * envelope(n, gate_n, .004, rel)
    # 'pluck': serra com brilho decaindo rapido
    dec = p.get('dec', 3.0)
    n = min(int(min(6.9 / dec, 3.0) * SR), gate_n + int(rel * SR)); t = np.arange(n) / SR
    s = np.zeros(n); tot = 0.0
    for h in range(1, 9):
        a = 1.0 / h
        s += a * np.exp(-t * (dec + 7 * (h - 1))) * np.sin(2 * np.pi * h * f * t)
        tot += a
    return s / tot * 1.6 * envelope(n, gate_n, .003, rel)


def i_sopro(f, gate_n, p):
    """Flauta suave: senoide com vibrato atrasado e um pouco de sopro filtrado."""
    rel = .25
    n = gate_n + int(rel * SR); t = np.arange(n) / SR
    vd = .004 * np.clip((t - .3) / .4, 0, 1)
    fase = np.cumsum(f * (1 + vd * np.sin(2 * np.pi * 5 * t))) / SR
    s = np.sin(2 * np.pi * fase) + .18 * np.sin(4 * np.pi * fase) + .05 * np.sin(6 * np.pi * fase)
    ru = filtro_fft(rng_de('sopro', round(f, 2), n).standard_normal(n), lo=f, hi=3 * f)
    ru /= np.std(ru) + 1e-9
    s = s / 1.23 + .035 * ru
    return s * envelope(n, gate_n, .07, rel)


INS = {'pad': i_pad, 'pluck': i_pluck, 'modal': i_modal, 'piano': i_piano, 'rhodes': i_rhodes,
       'metal': i_metal, 'baixo': i_baixo, 'sopro': i_sopro}


# ----------------------------------------------------------------------------- bateria
def _varredura(f0, f1, tau, n):
    t = np.arange(n) / SR
    fq = f1 + (f0 - f1) * np.exp(-t / tau)
    return np.sin(2 * np.pi * np.cumsum(fq) / SR)


_tambores = {}


def tambor(nome, var):
    key = (nome, var)
    if key in _tambores:
        return _tambores[key]
    r = rng_de('tambor', nome, var)
    j = 1 + .02 * (var - 1)
    dur = {'taiko': 1.4, 'prato': 2.6, 'chimbal_aberto': .5, 'bumbo': .5, 'bumbo_suave': .5,
           'coracao': .4, 'tom': .6}.get(nome, .25)
    n = int(dur * SR); t = np.arange(n) / SR
    z = r.standard_normal(n)
    if nome == 'bumbo':
        s = _varredura(150 * j, 48 * j, .04, n) * np.exp(-t * 8) + .12 * filtro_fft(z, hi=3000) * np.exp(-t * 120)
    elif nome == 'bumbo_suave':
        s = _varredura(95 * j, 50 * j, .05, n) * np.exp(-t * 7)
    elif nome == 'coracao':
        s = filtro_fft(_varredura(80 * j, 45 * j, .04, n) * np.exp(-t * 11), hi=220)
    elif nome == 'taiko':
        s = (_varredura(105 * j, 60 * j, .07, n) * np.exp(-t * 3.8)
             + .35 * _varredura(170 * j, 100 * j, .05, n) * np.exp(-t * 9)
             + .5 * filtro_fft(z, hi=700) / 3 * np.exp(-t * 30))
    elif nome == 'tom':
        s = _varredura(200 * j, 135 * j, .06, n) * np.exp(-t * 7) + .2 * filtro_fft(z, 300, 2000) * np.exp(-t * 40)
    elif nome == 'caixa':
        s = .55 * np.sin(2 * np.pi * 185 * j * t) * np.exp(-t * 28) + filtro_fft(z, 1500, 7000) * np.exp(-t * 16)
    elif nome == 'palmas':
        e = np.zeros(n)
        for k in range(3):
            d0 = k * .009
            e += (t >= d0) * np.exp(-np.maximum(t - d0, 0) * 350)
        e += .8 * (t >= .027) * np.exp(-np.maximum(t - .027, 0) * 20)
        s = filtro_fft(z, 900, 3200) * e
    elif nome == 'chimbal':
        s = filtro_fft(z, 7500, 15000, 3) * np.exp(-t * 50)
    elif nome == 'chimbal_aberto':
        s = filtro_fft(z, 7000, 15000, 3) * np.exp(-t * 8)
    elif nome == 'shaker':
        s = filtro_fft(z, 4500, 11000) * np.clip(t / .015, 0, 1) * np.exp(-t * 28)
    elif nome == 'estalo':
        s = filtro_fft(z, 1800, 5000) * np.exp(-t * 55)
    elif nome == 'tique':
        s = .6 * filtro_fft(z, 3000, 7000) * np.exp(-t * 180) + np.sin(2 * np.pi * 3200 * j * t) * np.exp(-t * 130)
    elif nome == 'taque':
        s = .6 * filtro_fft(z, 2000, 5000) * np.exp(-t * 170) + np.sin(2 * np.pi * 2300 * j * t) * np.exp(-t * 120)
    elif nome == 'aro':
        s = (np.sin(2 * np.pi * 800 * j * t) * np.exp(-t * 55) + .5 * np.sin(2 * np.pi * 1650 * j * t) * np.exp(-t * 80)
             + .3 * filtro_fft(z, 2000, 6000) * np.exp(-t * 90))
    elif nome == 'prato':
        s = filtro_fft(z, 3500, 13000) * np.exp(-t * 1.8)
    else:
        raise ValueError(nome)
    s = s / (np.max(np.abs(s)) + 1e-12)
    s[-64:] *= np.linspace(1, 0, 64)
    _tambores[key] = s
    return s


# ----------------------------------------------------------------------------- harmonia
NOTA_PC = {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11}
QUAL = {'': [0, 4, 7], 'm': [0, 3, 7], '7': [0, 4, 7, 10], 'm7': [0, 3, 7, 10], 'maj7': [0, 4, 7, 11],
        'maj9': [0, 4, 7, 11, 14], 'm9': [0, 3, 7, 10, 14], 'add9': [0, 4, 7, 14], 'sus2': [0, 2, 7],
        'sus4': [0, 5, 7], '7sus4': [0, 5, 7, 10], 'dim': [0, 3, 6], '5': [0, 7], '6': [0, 4, 7, 9]}
ESCALAS = {'maior': [0, 2, 4, 5, 7, 9, 11], 'menor': [0, 2, 3, 5, 7, 8, 10],
           'mixo': [0, 2, 4, 5, 7, 9, 10], 'dorico': [0, 2, 3, 5, 7, 9, 10]}


def pc_de(nome):
    pc = NOTA_PC[nome[0]]
    for a in nome[1:]:
        pc += 1 if a == '#' else -1
    return pc % 12


def acorde(sym):
    m = re.fullmatch(r'([A-G][#b]?)([^/]*)(?:/([A-G][#b]?))?', sym)
    raiz = pc_de(m[1]); q = QUAL[m[2]]
    tons = []
    for i in q:
        pc = (raiz + i) % 12
        if pc not in tons:
            tons.append(pc)
    terca = next((i for i in q if i in (3, 4)), q[1])
    return dict(sym=sym, raiz=raiz, ints=q, tons=tons, pcs=set(tons),
                baixo=pc_de(m[3]) if m[3] else raiz, terca=terca)


def na_faixa(pc, lo):
    return lo + (pc - lo) % 12


def voz(ch, lo, n=None, abre=False):
    tons = list(ch['tons'])
    if n and len(tons) > n:
        ints = list(ch['ints'])
        while len(tons) > n:
            k = ints.index(7) if 7 in ints and len(ints) > 2 else len(ints) - 1
            tons.pop(k); ints.pop(k)
    v = sorted(na_faixa(pc, lo) for pc in tons)
    if abre and len(v) >= 3:
        v[1] += 12
        v.sort()
    return v


def escada(ch, lo, oit=3):
    base = sorted(set(na_faixa(pc, lo) for pc in ch['tons']))
    return [m + 12 * o for o in range(oit) for m in base]


def parse_ritmo(r):
    """'x--.o-' -> [(passo, duracao_em_passos, vel)]. x forte, o fraco, - sustenta, . pausa."""
    out = []
    for k, c in enumerate(r):
        if c in 'xo':
            d = 1
            while k + d < len(r) and r[k + d] == '-':
                d += 1
            out.append((k, d, 1.0 if c == 'x' else .65))
    return out


def ciclo(v, b):
    return v[b % len(v)] if isinstance(v, (list, tuple)) else v


# ----------------------------------------------------------------------------- motor da faixa
class Trilha:
    def __init__(self, s):
        self.s = s
        self.comp = s.get('compasso', 4)
        self.bar = int(round(SR * 60.0 / s['bpm'] * self.comp))
        self.I = s['intro']; self.B = len(s['prog']); self.R = s.get('reps', 2); self.O = s.get('fim', 2)
        self.prog = [acorde(c) for c in s['prog']]
        self.final = acorde(s.get('final', s['prog'][0]))
        self.cauda = s.get('cauda', 1.5)
        self.nbar = self.I + self.R * self.B
        self.n = (self.nbar + self.O) * self.bar + int(self.cauda * SR)
        self.bus = {k: np.zeros((2, self.n)) for k in ('dry', 'rev', 'dly')}
        self.cache = {}
        self.energia = {}
        self._pump = None
        # loop = uma repeticao inteira do meio (a 2a quando reps=2, a do meio quando reps=3)
        rl = 1 if self.R <= 3 else self.R // 2
        self.loop = ((self.I + rl * self.B) * self.bar, (self.I + (rl + 1) * self.B) * self.bar)

    # ---- infraestrutura
    def barras(self):
        """(g, b, segmento): g = compasso global, b = indice no corpo, segmento 'i' ou rep."""
        for g in range(self.nbar):
            if g < self.I:
                yield g, (self.B - self.I + g) % self.B, 'i'
            else:
                yield g, (g - self.I) % self.B, (g - self.I) // self.B

    def ativa(self, L, g, b, seg):
        if seg == 'i':
            it = L.get('intro', False)
            if it is True:
                return True
            if not it:
                return False
            return g >= self.I - it
        m = L.get('secoes')
        return m is None or m[b] == '1'

    def ganho(self, L, b, seg):
        gl = L.get('ganho')
        if gl is None:
            return 1.0
        return gl[b] * (.85 if seg == 'i' else 1.0)

    def nota(self, ins, midi, gate_n):
        nome, p = ins
        key = (nome, frz(p), round(midi, 3), int(gate_n))
        x = self.cache.get(key)
        if x is None:
            x = INS[nome](hz(midi), int(gate_n), p).astype(np.float32)
            self.cache[key] = x
        return x

    def curva_pump(self, prof):
        if self._pump is None:
            beat = self.bar / self.comp
            u = (np.arange(self.n) % beat) / SR
            sh = np.where(u < .01, u / .01, np.exp(-(u - .01) / .11))
            self._pump = 1 - prof * sh
        return self._pump

    def soma(self, x, pos, g, L, nome):
        pos = int(pos)
        if pos >= self.n or g <= 0:
            return
        pan = L.get('pan', .5)
        if x.ndim == 1:
            x = np.stack([x * np.cos(pan * np.pi / 2), x * np.sin(pan * np.pi / 2)]) * np.sqrt(2)
        elif pan != .5:
            x = x * np.array([[min(1, 2 * (1 - pan))], [min(1, 2 * pan)]])
        end = min(self.n, pos + x.shape[1])
        seg = x[:, :end - pos] * g
        if L.get('pump'):
            seg = seg * self.curva_pump(L['pump'])[pos:end]
        self.bus['dry'][:, pos:end] += seg
        if L.get('rev', .25):
            self.bus['rev'][:, pos:end] += seg * L.get('rev', .25)
        if L.get('dly'):
            self.bus['dly'][:, pos:end] += seg * L['dly']
        self.energia[nome] = self.energia.get(nome, 0.0) + float(np.sum(seg.astype(np.float64) ** 2))

    # ---- camadas
    def render(self):
        for i, L in enumerate(self.s['camadas']):
            getattr(self, 'c_' + L['tipo'])(i, L)
        return self.masterizar()

    def _passo(self, L):
        passos = L.get('passos', 16 if self.comp == 4 else 12)
        return passos, self.bar / passos

    def _pos(self, L, g, k, stp):
        sw = L.get('swing', 0) * stp if k % 2 == 1 else 0
        return g * self.bar + int(round(k * stp + sw))

    def _notas_acorde(self, L, ch):
        if L.get('notas_fixas'):
            return list(L['notas_fixas'])
        return voz(ch, L.get('lo', 55), L.get('n'), L.get('abre', False))

    def c_acorde(self, i, L):
        nome = f"{i}:acorde:{L['ins'][0]}"
        vol = L.get('vol', .08)
        o0 = self.nbar * self.bar
        if L.get('ritmo') is None:
            lista = list(self.barras())
            j = 0
            while j < len(lista):
                g, b, seg = lista[j]
                if not self.ativa(L, g, b, seg):
                    j += 1; continue
                ch = self.prog[b]
                chave = 'fixo' if L.get('notas_fixas') else ch['sym']
                run = 1
                while j + run < len(lista):
                    g2, b2, s2 = lista[j + run]
                    c2 = 'fixo' if L.get('notas_fixas') else self.prog[b2]['sym']
                    if s2 != seg or c2 != chave or not self.ativa(L, g2, b2, s2) or not L.get('junta', True):
                        break
                    run += 1
                gate = run * self.bar + int(.05 * SR)
                gn = self.ganho(L, b, seg)
                for m in self._notas_acorde(L, ch):
                    self.soma(self.nota(L['ins'], m, gate), g * self.bar, vol * gn, L, nome)
                j += run
        else:
            passos, stp = self._passo(L)
            for g, b, seg in self.barras():
                if not self.ativa(L, g, b, seg):
                    continue
                ch = self.prog[b]; gn = self.ganho(L, b, seg)
                notas = self._notas_acorde(L, ch)
                ac = L.get('acentos', [1.0])
                for k, d, v in parse_ritmo(ciclo(L['ritmo'], b)):
                    gate = int(d * stp * L.get('gate', .9))
                    sobe = L.get('updown') and k % 2 == 1
                    ordem = notas[::-1] if sobe else notas
                    vel = v * ac[k % len(ac)] * (.75 if sobe else 1.0) * (1 + .08 * (hum(i, b, k) - .5))
                    for q, m in enumerate(ordem):
                        pos = self._pos(L, g, k, stp) + int(q * L.get('strum', 0) * SR)
                        self.soma(self.nota(L['ins'], m, gate), pos, vol * vel * gn, L, nome)
        if L.get('fim', True):
            gate = self.O * self.bar - int(.3 * SR)
            for q, m in enumerate(self._notas_acorde(L, self.final)):
                self.soma(self.nota(L['ins'], m, gate), o0 + int(q * L.get('strum', 0) * SR), vol, L, nome)

    def c_arpejo(self, i, L):
        nome = f"{i}:arpejo:{L['ins'][0]}"
        passos, stp = self._passo(L)
        vol = L.get('vol', .1); lo = L.get('lo', 60); ac = L.get('acentos', [1.0])
        gate = int(L.get('dur', 1) * stp)
        for g, b, seg in self.barras():
            if not self.ativa(L, g, b, seg):
                continue
            lad = escada(self.prog[b], lo, L.get('oit', 3)); gn = self.ganho(L, b, seg)
            pad = L['padrao'] if not isinstance(L['padrao'][0], (list, tuple)) else ciclo(L['padrao'], b)
            for k, idx in enumerate(pad):
                if idx is None:
                    continue
                vel = ac[k % len(ac)] * (1 + .08 * (hum(i, b, k) - .5))
                self.soma(self.nota(L['ins'], lad[idx % len(lad)], gate), self._pos(L, g, k, stp), vol * vel * gn, L, nome)
        if L.get('fim', True):
            lad = escada(self.final, lo, L.get('oit', 3))
            pad = L['padrao'] if not isinstance(L['padrao'][0], (list, tuple)) else L['padrao'][0]
            notas = sorted(set(lad[x % len(lad)] for x in pad if x is not None))[:5]
            o0 = self.nbar * self.bar; gate = int(self.O * self.bar * .8)
            for q, m in enumerate(notas):
                self.soma(self.nota(L['ins'], m, gate), o0 + int(q * stp * .5), vol * (1 - .08 * q), L, nome)

    def c_baixo(self, i, L):
        nome = f"{i}:baixo:{L['ins'][0]}"
        passos, stp = self._passo(L)
        vol = L.get('vol', .2) * (FATOR_GRAVE if L['ins'][0] == 'baixo' else 1.0); lo = L.get('lo', 36)
        for g, b, seg in self.barras():
            if not self.ativa(L, g, b, seg):
                continue
            ch = self.prog[b]; prox = self.prog[(b + 1) % self.B]; gn = self.ganho(L, b, seg)
            r0 = na_faixa(ch['baixo'], lo)
            pad = ciclo(L['padrao'], b)
            for k, c in enumerate(pad):
                if c in '-.':
                    continue
                d = 1
                while k + d < len(pad) and pad[k + d] == '-':
                    d += 1
                C = c.upper()
                m = {'R': r0, 'O': r0 + 12, 'F': r0 + 7, 'T': na_faixa(ch['raiz'], lo) + ch['terca'],
                     'A': na_faixa(prox['baixo'], lo) - 1}[C]
                vel = (1.0 if c == C else .65) * (1 + .06 * (hum(i, b, k) - .5))
                gate = int(d * stp * L.get('gate', .92))
                self.soma(self.nota(L['ins'], m, gate), self._pos(L, g, k, stp), vol * vel * gn, L, nome)
        if L.get('fim', True):
            gate = int(self.O * self.bar * .8)
            self.soma(self.nota(L['ins'], na_faixa(self.final['baixo'], lo), gate), self.nbar * self.bar, vol, L, nome)

    def _gerar_melodia(self, i, L):
        lo, hi = L['faixa']
        esc = ESCALAS[L.get('escala', self.s['modo'])]; raiz = self.s['raiz']
        notas = [m for m in range(lo, hi + 1) if (m - raiz) % 12 in esc]
        passos = L['passos']; batida = max(1, passos // self.comp)
        prev = notas[len(notas) // 2]
        out = {}
        for b in range(self.B):
            r = rng_de(self.s['id'], 'mel', i, b)
            ons = parse_ritmo(ciclo(L['ritmos'], b))
            pcs = self.prog[b]['pcs']
            ev = []
            for j, (k, d, v) in enumerate(ons):
                ultimo = (j == len(ons) - 1) and (b % 4 == 3)
                if k % batida == 0 or j == 0 or ultimo:
                    cand = [m for m in notas if m % 12 in pcs]
                    if ultimo:
                        cand = [m for m in cand if m % 12 == self.prog[b]['raiz']] or cand
                    cand.sort(key=lambda m: abs(m - prev) + r.uniform(0, 2.5) + (2.5 if m == prev else 0))
                    m = cand[0]
                else:
                    ix = min(range(len(notas)), key=lambda q: abs(notas[q] - prev))
                    pas = int(r.choice([-2, -1, -1, 1, 1, 2]))
                    if ix > .75 * len(notas):
                        pas = -abs(pas)
                    elif ix < .25 * len(notas):
                        pas = abs(pas)
                    m = notas[int(np.clip(ix + pas, 0, len(notas) - 1))]
                vel = v * (1.0 if k % batida == 0 else .82) * (.95 + .1 * r.uniform())
                ev.append((k, d, m, vel))
                prev = m
            out[b] = ev
        return out, prev

    def c_melodia(self, i, L):
        nome = f"{i}:melodia:{L['ins'][0]}"
        passos, stp = self._passo(L)
        mel, ult = self._gerar_melodia(i, L)
        vol = L.get('vol', .08)
        for g, b, seg in self.barras():
            if not self.ativa(L, g, b, seg):
                continue
            gn = self.ganho(L, b, seg)
            for k, d, m, vel in mel[b]:
                gate = int(d * stp * L.get('gate', .92))
                self.soma(self.nota(L['ins'], m, gate), self._pos(L, g, k, stp), vol * vel * gn, L, nome)
        if L.get('fim', True):
            lo, hi = L['faixa']
            cand = [m for m in range(lo, hi + 1) if m % 12 == self.final['raiz']]
            m = min(cand, key=lambda q: abs(q - ult))
            self.soma(self.nota(L['ins'], m, int(self.O * self.bar * .7)), self.nbar * self.bar, vol * .9, L, nome)

    def c_bateria(self, i, L):
        nome = f"{i}:bateria:{L['tambor']}"
        passos, stp = self._passo(L)
        vol = L.get('vol', .3) * FATOR_TAMBOR.get(L['tambor'], 1.0)
        vmap = {'x': 1.0, 'o': .65, 'g': .35}
        for g, b, seg in self.barras():
            if not self.ativa(L, g, b, seg):
                continue
            gn = self.ganho(L, b, seg)
            for k, c in enumerate(ciclo(L['padrao'], b)):
                if c not in vmap:
                    continue
                var = int(hum(i, b, k, 'v') * 3)
                vel = vmap[c] * (1 + .1 * (hum(i, b, k) - .5))
                self.soma(tambor(L['tambor'], var), self._pos(L, g, k, stp), vol * vel * gn, L, nome)
        if L.get('fim'):
            self.soma(tambor(L['tambor'], 1), self.nbar * self.bar, vol, L, nome)

    def c_eventos(self, i, L):
        nome = f"{i}:eventos:{L['ins'][0]}"
        passos, stp = self._passo(L)
        vol = L.get('vol', .05)
        for g, b, seg in self.barras():
            if not self.ativa(L, g, b, seg):
                continue
            for eb, k, notas, d, v in L['eventos']:
                if eb != b:
                    continue
                for m in notas:
                    self.soma(self.nota(L['ins'], m, int(d * stp)), self._pos(L, g, k, stp), vol * v, L, nome)

    def c_subida(self, i, L):
        """Ruido em crescendo (tipo prato ao contrario) terminando no inicio dos compassos 'alvos'."""
        nome = f"{i}:subida"
        nc = L.get('compassos', 2)
        n = nc * self.bar
        z = filtro_fft(rng_de(self.s['id'], 'subida', i).standard_normal(n), 900, 9000)
        z /= np.std(z) + 1e-9
        t = np.arange(n) / n
        x = z * t ** 3
        x[-int(.015 * SR):] *= np.linspace(1, 0, int(.015 * SR))
        for g, b, seg in self.barras():
            if seg == 'i' or not self.ativa(L, g, b, seg):
                continue
            if any((b + nc) % self.B == a for a in L['alvos']):
                self.soma(x, g * self.bar, L.get('vol', .04), L, nome)

    # ---- mixagem e master
    def masterizar(self):
        s = self.s
        dry, rev, dly = self.bus['dry'], self.bus['rev'], self.bus['dly']
        ec = s.get('eco', {})
        D = int(round(self.bar / self.comp * ec.get('beats', .75)))
        fb = ec.get('fb', .35)
        m = dly.mean(0)
        wet_d = np.zeros_like(dry)
        for k in range(1, 7):
            if k * D >= self.n:
                break
            wet_d[k % 2, k * D:] += fb ** (k - 1) * m[:-k * D]
        wet_d *= ec.get('nivel', .7)
        rv = s.get('rev', {})
        ir = gerar_ir(rv.get('t60', 2.4), s['id'])
        wet_r = convolver(rev + .35 * wet_d, ir) * rv.get('nivel', 1.0)
        self.bus = None
        mix = dry + wet_d + wet_r
        del dry, rev, dly, wet_d, wet_r
        mix = eq_mestre(mix, s)
        mix, gr = limitar(mix, s.get('plr', 12.5))
        self.gr = gr
        nfi = int(.01 * SR)
        mix[:, :nfi] *= np.linspace(0, 1, nfi)
        nfo = int(2.0 * SR)
        mix[:, -nfo:] *= (np.cos(np.linspace(0, np.pi, nfo)) * .5 + .5)
        mix *= .8 / (np.max(np.abs(mix)) + 1e-12)
        return mix


def gerar_ir(t60, chave):
    n = int(t60 * 1.15 * SR)
    t = np.arange(n) / SR
    r = rng_de('ir', chave)
    out = np.zeros((2, n))
    pre = int(.018 * SR)
    for c in range(2):
        z = r.standard_normal(n)
        x = filtro_fft(z, 180, 2500) * np.exp(-6.9 * t / t60) + .6 * filtro_fft(z, 2500, 9000) * np.exp(-6.9 * t / (.4 * t60))
        x[:int(.004 * SR)] *= np.linspace(0, 1, int(.004 * SR))
        x = np.concatenate([np.zeros(pre), x])[:n]
        out[c] = x / np.sqrt(np.sum(x ** 2))
    return out


def convolver(x, ir):
    n = x.shape[1]; m = ir.shape[1]
    N = 1 << int(np.ceil(np.log2(n + m)))
    y = np.empty_like(x)
    for c in range(2):
        y[c] = np.fft.irfft(np.fft.rfft(x[c], N) * np.fft.rfft(ir[c], N), N)[:n]
    return y


def _sino_db(fr, fc, gdb, oct_):
    return gdb * np.exp(-(np.log2(np.maximum(fr, 1) / fc)) ** 2 / (2 * oct_ ** 2))


def eq_mestre(x, s):
    """EQ de fase zero: corta sub inutil, tira 'lama' em 250 Hz e abre espaco para a voz (300-3000 Hz)."""
    n = x.shape[1]
    N = 1 << int(np.ceil(np.log2(n + SR // 4)))
    fr = np.fft.rfftfreq(N, 1.0 / SR)
    gdb = (_sino_db(fr, 250, s.get('eq_lama', -2.0), .6) + _sino_db(fr, 1300, s.get('eq_voz', -3.5), 1.0)
           + _sino_db(fr, 12000, -1.5, 1.2))
    g = 10 ** (gdb / 20) / np.sqrt(1 + (32 / np.maximum(fr, 1e-3)) ** 4)
    y = np.empty_like(x)
    for c in range(2):
        y[c] = np.fft.irfft(np.fft.rfft(x[c], N) * g, N)[:n]
    return y


def lufs_aprox(x):
    n = x.shape[1]
    N = 1 << int(np.ceil(np.log2(n)))
    fr = np.fft.rfftfreq(N, 1.0 / SR)
    kdb = 4.0 / (1 + np.exp(-(np.log2(np.maximum(fr, 1) / 1500)) * 4))
    g = 10 ** (kdb / 20) / np.sqrt(1 + (38 / np.maximum(fr, 1e-3)) ** 4)
    e = np.zeros(n)
    for c in range(2):
        y = np.fft.irfft(np.fft.rfft(x[c], N) * g, N)[:n]
        e += y ** 2
    blk = int(.1 * SR); nb = n // blk
    eb = e[:nb * blk].reshape(nb, blk).mean(1)
    w = np.convolve(eb, np.ones(4) / 4, 'valid')
    lb = -.691 + 10 * np.log10(w + 1e-20)
    g1 = w[lb > -70]
    l1 = -.691 + 10 * np.log10(np.mean(g1))
    g2 = w[lb > l1 - 10]
    return -.691 + 10 * np.log10(np.mean(g2))


def min_movel(g, w):
    r = w // 2
    p = np.concatenate([np.full(r, g[0]), g, np.full(w, g[-1])])
    m = p.copy(); s = 1
    while s * 2 <= w:
        m = np.minimum(m, np.concatenate([m[s:], np.full(s, m[-1])]))
        s *= 2
    res = np.minimum(m, np.concatenate([m[w - s:], np.full(w - s, m[-1])]))
    return res[:len(g)]


def media_movel(g, w):
    r = w // 2
    p = np.concatenate([np.full(r, g[0]), g, np.full(r, g[-1])])
    c = np.concatenate([[0.0], np.cumsum(p)])
    return (c[w:] - c[:-w]) / w


def limitar(x, plr):
    """Limitador suave (janela centrada de 30 ms, invariante no tempo => nao quebra o loop).
    Segura o pico a 'plr' dB acima da loudness, para o loudnorm linear caber em TP -1,5."""
    L = lufs_aprox(x)
    thr = 10 ** ((L + plr) / 20)
    pk = np.max(np.abs(x), axis=0)
    greq = np.minimum(1.0, thr / np.maximum(pk, 1e-12))
    if greq.min() >= 1.0:
        return x, 0.0
    w = int(.03 * SR) | 1
    g = media_movel(min_movel(greq, w), w)
    return x * g, float(20 * np.log10(g.min()))


# ----------------------------------------------------------------------------- arquivos e ffmpeg
def escrever_wav(path, x):
    data = np.ascontiguousarray(x.T.astype('<f4')).tobytes()
    hdr = struct.pack('<4sI4s4sIHHIIHH4sI', b'RIFF', 36 + len(data), b'WAVE', b'fmt ', 16, 3, 2, SR,
                      SR * 8, 8, 32, b'data', len(data))
    with open(path, 'wb') as f:
        f.write(hdr); f.write(data)


def rodar(cmd):
    p = subprocess.run(cmd, capture_output=True, text=True)
    if p.returncode:
        raise RuntimeError(' '.join(cmd[:6]) + '\n' + p.stderr[-2000:])
    return p.stderr


def _json_final(txt):
    a = txt.rfind('{'); b = txt.rfind('}')
    return json.loads(txt[a:b + 1])


def medir_loudnorm(path):
    return _json_final(rodar(['ffmpeg', '-hide_banner', '-nostats', '-i', path, '-af',
                              f'loudnorm=I={ALVO_LUFS}:TP={ALVO_TP}:LRA=20:print_format=json', '-f', 'null', '-']))


def medir_ebur(path):
    txt = rodar(['ffmpeg', '-hide_banner', '-nostats', '-i', path, '-af', 'ebur128=peak=true', '-f', 'null', '-'])
    s = txt[txt.rfind('Summary:'):]
    f = lambda pat: float(re.search(pat, s).group(1))
    return {'I': f(r'I:\s+(-?[\d.]+) LUFS'), 'LRA': f(r'LRA:\s+(-?[\d.]+) LU'), 'TP': f(r'Peak:\s+(-?[\d.]+) dBFS')}


def duracao(path):
    p = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path],
                       capture_output=True, text=True)
    return float(p.stdout.strip())


def para_mp3(wav, mp3, br, titulo):
    """loudnorm em 2 passadas (linear=true) -> mp3; mede o mp3 com ebur128 e corrige se sair da tolerancia."""
    m = medir_loudnorm(wav)
    extra = 0.0; tipo = None; e = None
    for _ in range(4):
        af = (f"loudnorm=I={ALVO_LUFS}:TP={ALVO_TP}:LRA=20:measured_I={m['input_i']}:measured_TP={m['input_tp']}"
              f":measured_LRA={m['input_lra']}:measured_thresh={m['input_thresh']}:offset={m['target_offset']}"
              f":linear=true:print_format=json")
        if abs(extra) > 1e-6:
            af += f",volume={extra:.3f}dB"
        txt = rodar(['ffmpeg', '-y', '-hide_banner', '-nostats', '-i', wav, '-af', af, '-ar', '44100', '-ac', '2',
                     '-c:a', 'libmp3lame', '-b:a', br, '-map_metadata', '-1', '-metadata', f'title={titulo}',
                     '-metadata', 'artist=Vinculo Digital (trilha original)', mp3])
        tipo = _json_final(txt).get('normalization_type')
        e = medir_ebur(mp3)
        if abs(e['I'] - ALVO_LUFS) <= TOL_LU and e['TP'] <= -1.2:
            break
        corr = ALVO_LUFS - e['I']
        if e['TP'] + corr > -1.2:
            corr = -1.2 - e['TP']
        extra += corr
    return e, tipo, extra


def decodificar(path):
    p = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-f', 'f32le', '-ac', '2', '-ar', str(SR), '-'],
                       capture_output=True)
    return np.frombuffer(p.stdout, '<f4').reshape(-1, 2).T.astype(np.float64)


def _rms(a):
    return float(np.sqrt(np.mean(a ** 2)) + 1e-12)


def checar_loop(x, ls, le):
    """Concatena x[ls:le] 3x e mede as 2 emendas.
    emenda_db: salto amostra-a-amostra na emenda vs vizinhanca (diferencas RMS de +-20 ms, ou o salto
               natural no mesmo ponto do arquivo, o que for maior). Clique audivel => > 6 dB.
    rms_dif_db: diferenca entre o salto de RMS (janelas de 20 ms antes/depois) na emenda e no ponto natural.
    casamento_db: energia de x[le-0,5s:le] - x[ls-0,5s:ls] relativa ao sinal (caudas iguais => bem negativo)."""
    seg = x[:, ls:le]; Lg = seg.shape[1]
    y = np.concatenate([seg, seg, seg], axis=1)
    w = int(.02 * SR)
    nat_salto = float(np.max(np.abs(x[:, ls] - x[:, ls - 1])))
    nat_rms = 20 * np.log10(_rms(x[:, ls:ls + w]) / _rms(x[:, ls - w:ls]))
    emendas = []
    for s in (Lg, 2 * Lg):
        d = float(np.max(np.abs(y[:, s] - y[:, s - 1])))
        viz = np.abs(np.diff(y[:, s - w:s + w], axis=1))
        viz = np.delete(viz, w - 1, axis=1)
        ref = max(_rms(viz), nat_salto)
        cl = 20 * np.log10((d + 1e-12) / ref)
        rd = abs(20 * np.log10(_rms(y[:, s:s + w]) / _rms(y[:, s - w:s])) - nat_rms)
        emendas.append((cl, rd))
    h = int(.5 * SR)
    cas = 20 * np.log10(_rms(x[:, le - h:le] - x[:, ls - h:ls]) / _rms(x[:, ls - h:ls]))
    cl = max(e[0] for e in emendas); rd = max(e[1] for e in emendas)
    return {'emenda_db': round(float(cl), 1), 'rms_dif_db': round(float(rd), 2), 'casamento_db': round(float(cas), 1),
            'ok': bool(cl <= 6.0 and rd <= 1.5)}


def slug(txt):
    t = unicodedata.normalize('NFKD', txt).encode('ascii', 'ignore').decode()
    return re.sub(r'[^a-z0-9]+', '-', t.lower()).strip('-')


# ----------------------------------------------------------------------------- presets de timbre
PAD_QUENTE = ('pad', dict(tab='quente', atk=1.0, rel=2.0, det=9, vozes=3))
PAD = ('pad', dict(tab='pad', atk=.9, rel=1.8, det=10, vozes=3))
PAD_BRILHO = ('pad', dict(tab='brilho', atk=.4, rel=1.0, det=14, vozes=3))
CORDAS = ('pad', dict(tab='serra', atk=1.1, rel=1.6, det=7, vozes=3, vib=.0025, vhz=5.2))
CORDAS_LENTAS = ('pad', dict(tab='serra', atk=1.6, rel=1.6, det=6, vozes=3, vib=.002, vhz=4.9))
CORDAS_SUAVES = ('pad', dict(tab='pad', atk=1.3, rel=1.8, det=6, vozes=3, vib=.002, vhz=5.0))
CORDAS_GRAVE = ('pad', dict(tab='serra', atk=.5, rel=1.0, det=5, vozes=2, vib=.002, vhz=4.8))
CORDAS_CURTA = ('pad', dict(tab='serra', atk=.012, rel=.12, det=6, vozes=2))
ESCURO = ('pad', dict(tab='escuro', atk=2.5, rel=3.0, det=6, vozes=3))
PAD_ESCURO = ('pad', dict(tab='escuro', atk=2.0, rel=2.2, det=9, vozes=3))
ORGAO = ('pad', dict(tab='orgao', atk=1.2, rel=2.0, det=3, vozes=2))
CORO = ('pad', dict(tab='coro', atk=1.4, rel=2.0, det=8, vozes=3, vib=.003, vhz=4.6))
KALIMBA = ('modal', dict(modos='kalimba', dec=2.2))
MARIMBA = ('modal', dict(modos='marimba', dec=3.0))
SINO = ('modal', dict(modos='sino', dec=1.2))
GLOCK = ('modal', dict(modos='glock', dec=2.0))
VIBRA = ('modal', dict(modos='vibra', dec=1.0, trem=.25))
CAIXINHA = ('modal', dict(modos='caixinha', dec=1.8))
HARPA = ('pluck', dict(dec=1.6, bri=.55, pos=.3, damp=.35, abafa=False))
PLUCK_SUAVE = ('pluck', dict(dec=3.0, bri=.45, pos=.25, damp=.5))
PLUCK_BRILHO = ('pluck', dict(dec=5.0, bri=.75, pos=.12, damp=.25, H=14))
UKE = ('pluck', dict(dec=3.2, bri=.7, pos=.16, damp=.6, H=12))
PIZZ = ('pluck', dict(dec=7.0, bri=.4, pos=.35, damp=.7))
PIANO = ('piano', dict(bri=.55, dec=.9))
PIANO_SUAVE = ('piano', dict(bri=.4, dec=.7))
RHODES = ('rhodes', dict(ind=1.6, dec=1.0))
METAL = ('metal', dict(atk=.3, rel=.6, bri=.75, bsus=.5))
METAL_STAB = ('metal', dict(atk=.04, rel=.25, bri=.8, bsus=.45))
SOPRO = ('sopro', {})
SUB = ('baixo', dict(tipo='sub'))
BAIXO_REDONDO = ('baixo', dict(tipo='redondo', dec=1.4))
BAIXO_PLUCK = ('baixo', dict(tipo='pluck', dec=3.0))

V16 = '.' * 16


def S(a, b):
    return '0' * a + '1' * b


def rampa(n, a, b):
    return [a + (b - a) * k / (n - 1) for k in range(n)]


# ----------------------------------------------------------------------------- as 24 faixas
FAIXAS = [
    # ------------------------------------------------------------------ CALMA
    dict(id='calma-01', titulo='Manhã de vidro', estilo='calma', bpm=72, tom='Ré maior', raiz=2, modo='maior',
         desc='Pad quente levemente desafinado, kalimba em arpejo e grave macio; amanhecer sem pressa.',
         intro=2, fim=2, reps=2, rev=dict(t60=2.8), eco=dict(beats=.75, fb=.35),
         prog=['Dmaj7', 'Gmaj7', 'Bm7', 'Asus4', 'Dmaj7', 'Gmaj7', 'Em7', 'Asus4'],
         camadas=[
             dict(tipo='acorde', ins=PAD_QUENTE, lo=57, vol=.075, rev=.45, intro=True, abre=True),
             dict(tipo='arpejo', ins=KALIMBA, passos=8, padrao=[0, 2, 1, 3, 2, 4, 3, 1], lo=62, dur=3, vol=.12,
                  rev=.3, dly=.35, intro=1, acentos=[1, .75, .85, .75]),
             dict(tipo='baixo', ins=SUB, padrao='R-------', passos=8, lo=38, vol=.2),
             dict(tipo='melodia', ins=SINO, passos=8, ritmos=['x-----x-', 'x-------', 'x---x---', 'x-------'],
                  faixa=(66, 78), vol=.05, rev=.5, dly=.3, secoes='00001111'),
         ]),
    dict(id='calma-02', titulo='Rio sem pressa', estilo='calma', bpm=64, tom='Fá maior', raiz=5, modo='maior',
         desc='Piano elétrico por FM, vibrafone espaçado e baixo redondo, com chocalho quase sumido; tarde calma.',
         intro=1, fim=2, reps=2, rev=dict(t60=2.4), eco=dict(beats=.5, fb=.3),
         prog=['Fmaj7', 'C/E', 'Dm7', 'Bbmaj7', 'Fmaj7/A', 'Gm7', 'Bbmaj7', 'Csus4'],
         camadas=[
             dict(tipo='acorde', ins=RHODES, ritmo='x-----x-', passos=8, lo=53, vol=.07, rev=.3, dly=.12,
                  intro=True, gate=.95),
             dict(tipo='acorde', ins=PAD_QUENTE, lo=60, vol=.035, rev=.5),
             dict(tipo='baixo', ins=BAIXO_REDONDO, padrao='R-----F-', passos=8, lo=36, vol=.2),
             dict(tipo='melodia', ins=VIBRA, passos=8, ritmos=['x---..x-', 'x-------', '..x-x---', 'x-------'],
                  faixa=(65, 77), vol=.06, rev=.45, dly=.3),
             dict(tipo='bateria', tambor='shaker', padrao='..g...o...g...o.', vol=.05, secoes='00111111'),
         ]),
    dict(id='calma-03', titulo='Neblina no vale', estilo='calma', bpm=66, compasso=3, tom='Mi menor', raiz=4,
         modo='menor', desc='Valsa lenta em 3/4: cordas macias, marimba em arpejo e flauta sintética ao longe.',
         intro=2, fim=2, reps=3, rev=dict(t60=3.0), eco=dict(beats=1.0, fb=.3),
         prog=['Em9', 'Cmaj7', 'G', 'D/F#', 'Em9', 'Cmaj7', 'Am7', 'Bsus4'],
         camadas=[
             dict(tipo='acorde', ins=CORDAS_SUAVES, lo=52, abre=True, vol=.06, rev=.5, intro=True),
             dict(tipo='arpejo', ins=MARIMBA, passos=6, padrao=[0, 1, 2, 3, 2, 1], lo=59, dur=2, vol=.11, rev=.35,
                  dly=.2, intro=1, acentos=[1, .7, .8, .7, .8, .7]),
             dict(tipo='baixo', ins=SUB, padrao='R-----', passos=6, lo=36, vol=.2),
             dict(tipo='melodia', ins=SOPRO, passos=6, ritmos=['x-----', 'x--x--', 'x-----', '..x---'],
                  faixa=(64, 76), vol=.05, rev=.45, secoes='00001111'),
         ]),
    dict(id='calma-04', titulo='Céu de algodão', estilo='calma', bpm=78, tom='Lá bemol maior', raiz=8, modo='maior',
         desc='Harpa sintética em semicolcheias, pad quente e batida bem leve de bumbo e aro.',
         intro=2, fim=2, reps=2, rev=dict(t60=2.2), eco=dict(beats=.75, fb=.25),
         prog=['Ab', 'Fm7', 'Dbmaj7', 'Ebsus4', 'Ab/C', 'Fm7', 'Dbmaj9', 'Eb'],
         camadas=[
             dict(tipo='arpejo', ins=HARPA, passos=16, padrao=[0, 1, 2, 3, 4, 5, 4, 3, 2, 1, 2, 3, 4, 5, 4, 3],
                  lo=56, dur=4, vol=.07, rev=.4, intro=True, acentos=[1, .6, .7, .6]),
             dict(tipo='acorde', ins=PAD_QUENTE, lo=56, abre=True, vol=.05, rev=.45),
             dict(tipo='baixo', ins=SUB, padrao='R-------F-------', lo=36, vol=.19),
             dict(tipo='bateria', tambor='bumbo_suave', padrao='x.........x.....', vol=.3),
             dict(tipo='bateria', tambor='aro', padrao='........o.......', vol=.06, rev=.3),
             dict(tipo='bateria', tambor='shaker', padrao='g.g.o.g.g.g.o.g.', vol=.035),
         ]),
    # ------------------------------------------------------------------ MOTIVACIONAL
    dict(id='motivacional-01', titulo='Subida firme', estilo='motivacional', bpm=120, tom='Dó maior', raiz=0,
         modo='maior', desc='Bumbo 4/4, arpejo brilhante com efeito de respiração, baixo no contratempo e palmas.',
         intro=4, fim=2, reps=2, rev=dict(t60=1.8), eco=dict(beats=.75, fb=.3),
         prog=['C', 'G', 'Am', 'F', 'C', 'G', 'Am', 'F', 'F', 'G', 'Am', 'C/E', 'F', 'G', 'Am', 'G'],
         camadas=[
             dict(tipo='bateria', tambor='bumbo', padrao='x...x...x...x...', vol=.5, intro=2, fim=True, rev=.05),
             dict(tipo='bateria', tambor='palmas', padrao='....x.......x...', vol=.2, secoes=S(8, 8), rev=.3),
             dict(tipo='bateria', tambor='chimbal', padrao='..o...o...o...o.', vol=.07, intro=2),
             dict(tipo='bateria', tambor='shaker', padrao='gogogogogogogogo', vol=.03, secoes=S(8, 8)),
             dict(tipo='arpejo', ins=PLUCK_BRILHO, passos=16, padrao=[0, 1, 2, 3, 1, 2, 3, 4, 2, 3, 4, 5, 3, 4, 5, 6],
                  lo=60, dur=1.5, vol=.08, dly=.3, rev=.2, intro=True, pump=.45),
             dict(tipo='acorde', ins=PAD_BRILHO, lo=55, abre=True, vol=.05, pump=.55, rev=.35, intro=2),
             dict(tipo='baixo', ins=BAIXO_PLUCK, padrao='..R...R...R...R.', lo=36, vol=.2),
             dict(tipo='melodia', ins=GLOCK, passos=8, ritmos=['x-x-x---', 'x--x--x-', 'x-x-x-x-', 'x-------'],
                  faixa=(67, 79), vol=.05, dly=.3, secoes=S(8, 8)),
         ]),
    dict(id='motivacional-02', titulo='Passo à frente', estilo='motivacional', bpm=108, tom='Sol maior', raiz=7,
         modo='maior', desc='Piano pulsando em colcheias, bumbo e caixa, cordas que entram na segunda parte.',
         intro=2, fim=2, reps=2, rev=dict(t60=2.0), eco=dict(beats=.75, fb=.25),
         prog=['G', 'D/F#', 'Em7', 'Cadd9', 'G/B', 'C', 'Am7', 'Dsus4', 'Em7', 'C', 'G', 'D', 'Em7', 'C', 'Am7', 'D'],
         camadas=[
             dict(tipo='acorde', ins=PIANO, ritmo='xxxxxxxx', passos=8, lo=55, n=4, vol=.045, rev=.25, intro=True,
                  gate=.85, acentos=[1, .6, .8, .6, .9, .6, .8, .6]),
             dict(tipo='bateria', tambor='bumbo', padrao='x...x...x...x...', vol=.45, fim=True, rev=.05),
             dict(tipo='bateria', tambor='caixa', padrao='....x.......x...', vol=.2, rev=.3),
             dict(tipo='bateria', tambor='chimbal', padrao='o.o.o.o.o.o.o.o.', vol=.06),
             dict(tipo='acorde', ins=CORDAS, lo=60, abre=True, vol=.045, rev=.45, secoes=S(8, 8)),
             dict(tipo='baixo', ins=SUB, padrao='R.R.R.R.R.R.F.O.', lo=38, vol=.18),
         ]),
    dict(id='motivacional-03', titulo='Novo dia', estilo='motivacional', bpm=126, tom='Mi maior', raiz=4,
         modo='maior', desc='Glockenspiel em arpejo, baixo em oitavas, bumbo 4/4 com palmas e chocalho; energia de largada.',
         intro=4, fim=2, reps=2, rev=dict(t60=1.8), eco=dict(beats=.75, fb=.35),
         prog=['E', 'B/D#', 'C#m7', 'A', 'E', 'B/D#', 'C#m7', 'A', 'A', 'B', 'G#m7', 'C#m7', 'A', 'B', 'Esus4', 'E'],
         camadas=[
             dict(tipo='bateria', tambor='bumbo', padrao='x...x...x...x...', vol=.48, intro=2, fim=True, rev=.05),
             dict(tipo='bateria', tambor='palmas', padrao='....x.......x...', vol=.18, rev=.3),
             dict(tipo='bateria', tambor='shaker', padrao='gogogogogogogogo', vol=.035, intro=2),
             dict(tipo='bateria', tambor='chimbal_aberto', padrao='..o...o...o...o.', vol=.04, secoes=S(8, 8)),
             dict(tipo='arpejo', ins=GLOCK, passos=8, padrao=[0, 2, 4, 2, 1, 3, 5, 3], lo=64, dur=2, vol=.07,
                  dly=.35, rev=.25, intro=True),
             dict(tipo='acorde', ins=PAD_BRILHO, lo=56, abre=True, vol=.045, rev=.35),
             dict(tipo='baixo', ins=BAIXO_PLUCK, padrao='RORORORO', passos=8, lo=40, vol=.19),
             dict(tipo='melodia', ins=PLUCK_SUAVE, passos=8, ritmos=['x-x-x---', 'x--x--x-', 'x-x-x-x-', 'x-------'],
                  faixa=(64, 76), vol=.06, dly=.25, secoes=S(8, 8)),
         ]),
    dict(id='motivacional-04', titulo='Ponto de virada', estilo='motivacional', bpm=104, tom='Si bemol maior', raiz=10,
         modo='maior', desc='Ostinato de cordas em staccato, metais que crescem, bumbo 4/4 e viradas de tom.',
         intro=2, fim=2, reps=2, rev=dict(t60=2.2), eco=dict(beats=.75, fb=.25),
         prog=['Eb', 'Bb/D', 'Gm7', 'F', 'Eb', 'Bb/D', 'Cm7', 'F', 'Gm7', 'Eb', 'Bb', 'F', 'Gm7', 'Eb', 'Cm7', 'Fsus4'],
         camadas=[
             dict(tipo='arpejo', ins=CORDAS_CURTA, passos=8, padrao=[0, 0, 1, 0, 2, 0, 1, 0], lo=58, dur=.6,
                  vol=.07, rev=.3, intro=True, acentos=[1, .6, .8, .6]),
             dict(tipo='acorde', ins=METAL, lo=53, abre=True, vol=.045, rev=.4, secoes=S(8, 8)),
             dict(tipo='bateria', tambor='bumbo', padrao='x...x...x...x...', vol=.38, fim=True, rev=.05),
             dict(tipo='bateria', tambor='caixa', padrao='....x.......x...', vol=.17, rev=.3),
             dict(tipo='bateria', tambor='tom', padrao=[V16] * 7 + ['........o.o.x.xx'], vol=.3, rev=.3),
             dict(tipo='bateria', tambor='chimbal', padrao='gogogogogogogogo', vol=.045),
             dict(tipo='baixo', ins=SUB, padrao='R...R...R..RR...', lo=34, vol=.15),
         ]),
    # ------------------------------------------------------------------ REFLEXIVA / FE
    dict(id='reflexiva-01', titulo='Luz pela janela', estilo='reflexiva', bpm=66, tom='Dó maior', raiz=0,
         modo='maior', desc='Piano em acordes quebrados com melodia simples, cordas e violoncelo ao fundo; esperança.',
         intro=1, fim=2, reps=2, rev=dict(t60=2.8), eco=dict(beats=.75, fb=.2),
         prog=['C', 'Am7', 'Fmaj7', 'Gsus4', 'C/E', 'F', 'Dm7', 'G'],
         camadas=[
             dict(tipo='arpejo', ins=PIANO_SUAVE, passos=8, padrao=[0, 2, 1, 3, 0, 2, 1, 3], lo=48, dur=4, vol=.09,
                  rev=.35, intro=True, acentos=[1, .7, .8, .7]),
             dict(tipo='melodia', ins=PIANO, passos=8, ritmos=['x---x-x-', 'x-------', 'x-x-x---', 'x-------'],
                  faixa=(64, 76), vol=.1, rev=.35, dly=.1),
             dict(tipo='acorde', ins=CORDAS, lo=55, abre=True, vol=.04, rev=.5, secoes='00111111'),
             dict(tipo='baixo', ins=CORDAS_GRAVE, padrao='R-------', passos=8, lo=36, vol=.06),
         ]),
    dict(id='reflexiva-02', titulo='Oração silenciosa', estilo='reflexiva', bpm=60, tom='Mi bemol maior', raiz=3,
         modo='maior', desc='Órgão suave, piano em mínimas, coro sem palavras e sino distante; clima de oração.',
         intro=1, fim=2, reps=2, rev=dict(t60=3.4), eco=dict(beats=1.0, fb=.25),
         prog=['Eb', 'Ab/Eb', 'Bb/D', 'Cm7', 'Ab', 'Eb/G', 'Fm7', 'Bbsus4'],
         camadas=[
             dict(tipo='acorde', ins=ORGAO, lo=55, abre=True, vol=.05, rev=.5, intro=True),
             dict(tipo='acorde', ins=PIANO_SUAVE, ritmo='x-x-', passos=4, lo=55, vol=.04, rev=.4, gate=.95),
             dict(tipo='acorde', ins=CORO, lo=60, vol=.035, rev=.55, secoes='00001111'),
             dict(tipo='baixo', ins=SUB, padrao='R---', passos=4, lo=39, vol=.14),
             dict(tipo='arpejo', ins=SINO, passos=4, padrao=[3, None, None, None], lo=63, dur=4, vol=.045, rev=.55,
                  dly=.25, secoes='10101010', fim=False),
         ]),
    dict(id='reflexiva-03', titulo='Caminho de casa', estilo='reflexiva', bpm=72, tom='Ré mixolídio', raiz=2,
         modo='mixo', desc='Piano em arpejo contínuo, violoncelo, violinos longos e flauta; saudade boa, modal.',
         intro=2, fim=2, reps=2, rev=dict(t60=2.6), eco=dict(beats=.75, fb=.25),
         prog=['D', 'C', 'G/B', 'D', 'Am7', 'C', 'G', 'Dsus4'], final='D',
         camadas=[
             dict(tipo='arpejo', ins=PIANO_SUAVE, passos=8, padrao=[0, 1, 2, 3, 4, 3, 2, 1], lo=50, dur=3, vol=.085,
                  rev=.35, intro=True),
             dict(tipo='baixo', ins=CORDAS_GRAVE, padrao='R---F---', passos=8, lo=38, vol=.06),
             dict(tipo='acorde', ins=CORDAS, lo=62, vol=.035, rev=.5, secoes='00001111'),
             dict(tipo='melodia', ins=SOPRO, passos=8, ritmos=['x--x--x-', 'x-------', 'x-x-x-x-', 'x-------'],
                  faixa=(62, 74), vol=.055, rev=.4, dly=.2),
         ]),
    dict(id='reflexiva-04', titulo='Esperança', estilo='reflexiva', bpm=76, compasso=3, tom='Lá maior', raiz=9,
         modo='maior', desc='Piano em compasso de valsa com melodia cantável e cordas que abrem na segunda metade.',
         intro=1, fim=2, reps=2, rev=dict(t60=2.6), eco=dict(beats=1.0, fb=.2),
         prog=['A', 'E/G#', 'F#m', 'D', 'A/C#', 'D', 'Bm7', 'E', 'F#m', 'D', 'A', 'E', 'D', 'A/C#', 'Bm7', 'Esus4'],
         camadas=[
             dict(tipo='baixo', ins=PIANO, padrao='R..', passos=3, lo=45, vol=.1, rev=.3, intro=True),
             dict(tipo='acorde', ins=PIANO_SUAVE, ritmo='.xx', passos=3, lo=57, n=3, vol=.04, gate=.9, intro=True),
             dict(tipo='acorde', ins=CORDAS, lo=61, abre=True, vol=.04, rev=.5, secoes=S(4, 12)),
             dict(tipo='melodia', ins=PIANO, passos=6, ritmos=['x-----', 'x-x-x-', 'x---x-', 'x-----'],
                  faixa=(66, 78), vol=.09, rev=.35),
         ]),
    # ------------------------------------------------------------------ SUSPENSE
    dict(id='suspense-01', titulo='Sombra no corredor', estilo='suspense', bpm=90, tom='Ré menor', raiz=2,
         modo='menor', desc='Drone grave, pulso de baixo em semicolcheias, batida de coração e sinos em semitom.',
         intro=2, fim=2, reps=3, rev=dict(t60=3.0), eco=dict(beats=.75, fb=.35),
         prog=['Dm', 'Dm', 'Bb', 'A', 'Dm', 'Dm', 'Gm/Bb', 'A'], final='Dm',
         camadas=[
             dict(tipo='acorde', ins=ESCURO, notas_fixas=[38, 45], vol=.055, rev=.3, intro=True),
             dict(tipo='baixo', ins=BAIXO_PLUCK, padrao='Rrrr' * 4, lo=38, vol=.09, gate=.5, intro=1),
             dict(tipo='bateria', tambor='tique', padrao='o.o.o.o.o.o.o.o.', vol=.035),
             dict(tipo='bateria', tambor='coracao', padrao='x..o....x..o....', vol=.22, fim=True),
             dict(tipo='eventos', ins=SINO, passos=16, eventos=[(3, 8, [69, 70], 8, 1), (7, 8, [62, 63], 8, .8)],
                  vol=.04, rev=.6),
             dict(tipo='acorde', ins=CORDAS, notas_fixas=[74], vol=.025, rev=.5, secoes='00001111', fim=False),
         ]),
    dict(id='suspense-02', titulo='Relógio parado', estilo='suspense', bpm=76, tom='Fá sustenido menor', raiz=6,
         modo='menor', desc='Tique-taque de relógio, drone grave, caixinha de música e pares de sinos dissonantes.',
         intro=2, fim=2, reps=2, rev=dict(t60=3.2), eco=dict(beats=.5, fb=.3),
         prog=['F#m', 'F#m', 'D', 'C#7', 'F#m', 'Bm', 'D', 'C#'], final='F#m',
         camadas=[
             dict(tipo='bateria', tambor='tique', padrao='x.......x.......', vol=.09, intro=True),
             dict(tipo='bateria', tambor='taque', padrao='....x.......x...', vol=.08, intro=True),
             dict(tipo='acorde', ins=ESCURO, notas_fixas=[42, 49], vol=.065, rev=.3, intro=1),
             dict(tipo='acorde', ins=PAD_ESCURO, lo=54, vol=.04, rev=.5, secoes='00111111'),
             dict(tipo='eventos', ins=SINO, passos=16, vol=.035, rev=.6, dly=.2,
                  eventos=[(0, 8, [73, 74], 8, 1), (2, 4, [69, 70], 8, .8), (4, 8, [73, 74], 8, 1),
                           (6, 12, [66, 67], 8, .8)]),
             dict(tipo='arpejo', ins=CAIXINHA, passos=8, padrao=[0, None, 2, None, 1, None, None, None], lo=66,
                  dur=4, vol=.055, rev=.5, secoes='00001111'),
         ]),
    dict(id='suspense-03', titulo='Pistas', estilo='suspense', bpm=96, tom='Dó menor', raiz=0, modo='menor',
         desc='Pizzicato em ostinato, cordas graves que incham, chimbal fantasma e acordes de metal em cluster.',
         intro=2, fim=2, reps=3, rev=dict(t60=2.4), eco=dict(beats=.75, fb=.3),
         prog=['Cm', 'Ab', 'Fm', 'G', 'Cm', 'Ab', 'Db', 'G'], final='Cm',
         camadas=[
             dict(tipo='arpejo', ins=PIZZ, passos=8, padrao=[0, 2, 1, 2, 0, 2, 1, 3], lo=48, dur=1, vol=.11,
                  rev=.3, intro=True),
             dict(tipo='acorde', ins=CORDAS_LENTAS, lo=43, n=3, vol=.045, rev=.45),
             dict(tipo='bateria', tambor='chimbal', padrao='g.g.g.g.g.g.g.g.', vol=.06),
             dict(tipo='bateria', tambor='bumbo_suave', padrao='x.......x..x....', vol=.35, fim=True),
             dict(tipo='eventos', ins=METAL_STAB, passos=8, vol=.05, rev=.4,
                  eventos=[(3, 5, [55, 56, 62], 1, 1), (7, 5, [55, 56, 62], 1, 1)]),
             dict(tipo='baixo', ins=SUB, padrao='R-------', passos=8, lo=36, vol=.15),
         ]),
    dict(id='suspense-04', titulo='Noite fechada', estilo='suspense', bpm=72, tom='Si menor', raiz=11, modo='menor',
         desc='Drone muito grave, coração lento, sinos em semitom e ruído que sobe antes de cada virada.',
         intro=2, fim=2, reps=2, rev=dict(t60=3.6), eco=dict(beats=.75, fb=.3),
         prog=['Bm', 'Bm', 'G', 'F#', 'Bm', 'Bm', 'Em', 'F#'], final='Bm',
         camadas=[
             dict(tipo='acorde', ins=ESCURO, notas_fixas=[35, 42], vol=.06, rev=.3, intro=True),
             dict(tipo='bateria', tambor='coracao', padrao='x..o....x..o....', vol=.24, intro=1, fim=True),
             dict(tipo='eventos', ins=SINO, passos=16, vol=.035, rev=.65,
                  eventos=[(1, 8, [71, 72], 8, 1), (5, 4, [66, 67], 8, .8), (6, 12, [71, 72], 4, .7)]),
             dict(tipo='subida', alvos=[4, 0], compassos=2, vol=.05, rev=.4),
             dict(tipo='acorde', ins=CORDAS, lo=47, n=3, vol=.04, rev=.5, secoes='00001111'),
             dict(tipo='bateria', tambor='tique', padrao='o...o...o...o...', vol=.03, secoes='11110000'),
         ]),
    # ------------------------------------------------------------------ ALEGRE
    dict(id='alegre-01', titulo='Quintal ensolarado', estilo='alegre', bpm=120, tom='Fá maior', raiz=5, modo='maior',
         desc='Marimba com melodia saltitante, ukulele no contratempo, palmas e baixo redondo pulando.',
         intro=2, fim=2, reps=2, rev=dict(t60=1.6), eco=dict(beats=.75, fb=.2),
         prog=['F', 'Bb', 'C', 'F', 'Dm', 'Bb', 'C7', 'F', 'Bb', 'C', 'Am', 'Dm', 'Gm7', 'C', 'F', 'C7'], final='F',
         camadas=[
             dict(tipo='melodia', ins=MARIMBA, passos=8, ritmos=['x-x-x-x-', 'x---x-x-', 'xxx-x---', 'x-------'],
                  faixa=(65, 77), vol=.11, rev=.25, dly=.1),
             dict(tipo='acorde', ins=UKE, ritmo='.x.x.x.x', passos=8, lo=60, n=4, strum=.012, vol=.045, gate=.6,
                  rev=.25, intro=True),
             dict(tipo='bateria', tambor='palmas', padrao='....x.......x...', vol=.17, rev=.3),
             dict(tipo='bateria', tambor='bumbo_suave', padrao='x.......x.......', vol=.35, fim=True),
             dict(tipo='baixo', ins=BAIXO_REDONDO, padrao='R.F.O.F.', passos=8, lo=41, vol=.18, gate=.6),
             dict(tipo='bateria', tambor='shaker', padrao='gogogogogogogogo', vol=.03),
         ]),
    dict(id='alegre-02', titulo='Bicicleta', estilo='alegre', bpm=128, tom='Ré maior', raiz=2, modo='maior',
         desc='Ukulele batido para cima e para baixo, glockenspiel, palmas e bumbo; passeio de domingo.',
         intro=4, fim=2, reps=2, rev=dict(t60=1.6), eco=dict(beats=.75, fb=.25),
         prog=['D', 'G', 'A', 'D', 'Bm', 'G', 'A', 'A', 'G', 'A', 'F#m', 'Bm', 'G', 'A', 'D', 'D'],
         camadas=[
             dict(tipo='acorde', ins=UKE, ritmo='x.xx.xx.', passos=8, updown=True, strum=.01, lo=57, n=4, vol=.05,
                  gate=.7, rev=.2, intro=True),
             dict(tipo='melodia', ins=GLOCK, passos=8, ritmos=['x.x.x---', 'x-x-x-x-', 'x---x---', 'x.x.x.x.'],
                  faixa=(69, 81), vol=.045, dly=.25, secoes=S(8, 8)),
             dict(tipo='bateria', tambor='palmas', padrao='....x.......x...', vol=.17, intro=2, rev=.3),
             dict(tipo='bateria', tambor='bumbo', padrao='x...x...x...x...', vol=.3, intro=2, fim=True),
             dict(tipo='bateria', tambor='shaker', padrao='gogogogogogogogo', vol=.035),
             dict(tipo='baixo', ins=BAIXO_PLUCK, padrao='R..O.R.F', passos=8, lo=38, vol=.18),
         ]),
    dict(id='alegre-03', titulo='Feira de domingo', estilo='alegre', bpm=112, tom='Sol maior', raiz=7, modo='maior',
         desc='Suingue leve: baixo caminhando, piano em contratempo, marimba, estalos de dedo e prato de condução.',
         intro=2, fim=2, reps=2, rev=dict(t60=1.6), eco=dict(beats=.75, fb=.2),
         prog=['G', 'Em7', 'Am7', 'D7', 'G', 'Em7', 'C', 'D7', 'C', 'C#dim', 'G/D', 'E7', 'Am7', 'D7', 'G', 'D7'],
         final='G',
         camadas=[
             dict(tipo='baixo', ins=BAIXO_REDONDO, padrao='RTFA', passos=4, lo=40, vol=.2, gate=.85, intro=True),
             dict(tipo='acorde', ins=PIANO, ritmo='.x.x.x.x', passos=8, swing=.3, lo=58, n=3, vol=.045, gate=.45,
                  rev=.25),
             dict(tipo='melodia', ins=MARIMBA, passos=8, swing=.3,
                  ritmos=['x-xxx-x-', 'x---x-x-', 'x-x-xxx-', 'x-------'], faixa=(67, 79), vol=.1, rev=.25),
             dict(tipo='bateria', tambor='estalo', padrao='....x.......x...', vol=.14, rev=.2),
             dict(tipo='bateria', tambor='chimbal', padrao='x.xxx.xx', passos=8, swing=.3, vol=.04),
             dict(tipo='bateria', tambor='bumbo_suave', padrao='x.......x.......', vol=.28, fim=True),
         ]),
    dict(id='alegre-04', titulo='Pipa no ar', estilo='alegre', bpm=124, tom='Lá maior', raiz=9, modo='maior',
         desc='Kalimba em semicolcheias, palmas sincopadas, baixo saltando oitavas e pad claro no refrão.',
         intro=2, fim=2, reps=2, rev=dict(t60=1.8), eco=dict(beats=.75, fb=.25),
         prog=['A', 'D', 'F#m', 'E', 'A', 'D', 'Bm7', 'E', 'D', 'E', 'C#m7', 'F#m', 'D', 'E', 'A', 'E'], final='A',
         camadas=[
             dict(tipo='arpejo', ins=KALIMBA, passos=16, padrao=[0, 2, 4, 2, 1, 3, 5, 3] * 2, lo=61, dur=2,
                  vol=.06, rev=.3, dly=.2, intro=True, acentos=[1, .6, .75, .6]),
             dict(tipo='bateria', tambor='palmas', padrao='...x..x.....x...', vol=.15, rev=.3),
             dict(tipo='bateria', tambor='bumbo', padrao='x.....x...x.....', vol=.36, fim=True),
             dict(tipo='bateria', tambor='chimbal', padrao='..x...x...x...x.', vol=.05),
             dict(tipo='baixo', ins=BAIXO_PLUCK, padrao='R.O.R.O.R.O.ROR.', lo=33, vol=.17, gate=.6),
             dict(tipo='acorde', ins=PAD_BRILHO, lo=57, abre=True, vol=.035, rev=.4, secoes=S(8, 8)),
         ]),
    # ------------------------------------------------------------------ EPICA / INSPIRADORA
    dict(id='epica-01', titulo='Horizonte', estilo='epica', bpm=90, tom='Ré menor', raiz=2, modo='menor',
         desc='Cordas em ostinato que crescem, taikos sintetizados, metais e coro grave na segunda metade.',
         intro=2, fim=2, reps=3, rev=dict(t60=2.8), eco=dict(beats=.75, fb=.25),
         prog=['Dm', 'Bb', 'F', 'C', 'Dm', 'Bb', 'Gm', 'A'], final='Dm',
         camadas=[
             dict(tipo='arpejo', ins=CORDAS_CURTA, passos=8, padrao=[0, 0, 1, 0, 2, 0, 1, 0], lo=50, dur=.7,
                  vol=.075, ganho=rampa(8, .6, 1.0), rev=.35, intro=True),
             dict(tipo='baixo', ins=CORDAS_GRAVE, padrao='R-------', passos=8, lo=38, vol=.07, ganho=rampa(8, .6, 1.0)),
             dict(tipo='acorde', ins=METAL, lo=53, abre=True, vol=.045, rev=.4, secoes='00001111'),
             dict(tipo='bateria', tambor='taiko', padrao='x.......x.x.....', vol=.5, secoes='00111111',
                  ganho=rampa(8, .6, 1.0), fim=True, rev=.25),
             dict(tipo='bateria', tambor='tom', padrao=[V16] * 7 + ['....o.o.x.x.xxxx'], vol=.25, rev=.25),
             dict(tipo='acorde', ins=CORO, lo=62, vol=.03, rev=.55, secoes='00001111'),
             dict(tipo='subida', alvos=[4], compassos=2, vol=.04, rev=.4),
             dict(tipo='bateria', tambor='prato', padrao=V16, vol=.08, fim=True, rev=.4),
         ]),
    dict(id='epica-02', titulo='Conquista', estilo='epica', bpm=96, tom='Dó menor', raiz=0, modo='menor',
         desc='Taikos em padrão marcado, metais em ataques curtos, coro e melodia de cordas; batalha vencida.',
         intro=2, fim=2, reps=3, rev=dict(t60=2.6), eco=dict(beats=.75, fb=.2),
         prog=['Cm', 'Ab', 'Eb', 'Bb', 'Cm', 'Ab', 'Fm', 'G'], final='Cm',
         camadas=[
             dict(tipo='bateria', tambor='taiko', padrao='x..x..x.x...x...', vol=.42, fim=True, rev=.25),
             dict(tipo='bateria', tambor='tom', padrao=[V16] * 6 + ['x.x.x.x.x.x.x.x.', 'x.x.x.x.xxxxxxxx'],
                  vol=.22, rev=.25),
             dict(tipo='acorde', ins=METAL_STAB, ritmo='x--x--x-', passos=8, lo=55, abre=True, vol=.05, rev=.35,
                  intro=1),
             dict(tipo='acorde', ins=CORO, lo=60, vol=.035, rev=.5, intro=True),
             dict(tipo='baixo', ins=SUB, padrao='R-------', passos=8, lo=36, vol=.12),
             dict(tipo='melodia', ins=CORDAS, passos=4, ritmos=['x---', 'x-x-', 'x---', 'x-x-'], faixa=(67, 79),
                  vol=.045, rev=.45, secoes='00001111'),
             dict(tipo='bateria', tambor='prato', padrao=V16, vol=.08, fim=True, rev=.4),
         ]),
    dict(id='epica-03', titulo='Levante', estilo='epica', bpm=84, tom='Sol maior', raiz=7, modo='maior',
         desc='Cordas amplas em crescendo, tímpanos rufando, melodia de metais e harpa; sensação de vitória.',
         intro=2, fim=2, reps=2, rev=dict(t60=2.8), eco=dict(beats=.75, fb=.2),
         prog=['G', 'D/F#', 'Em', 'C', 'G/B', 'C', 'Am7', 'D'], final='G',
         camadas=[
             dict(tipo='acorde', ins=CORDAS, lo=55, abre=True, vol=.05, rev=.45, ganho=rampa(8, .7, 1.0), intro=True),
             dict(tipo='baixo', ins=CORDAS_GRAVE, padrao='R---F---', passos=8, lo=38, vol=.07),
             dict(tipo='bateria', tambor='taiko', padrao='x.......x.......', vol=.5, fim=True, rev=.25),
             dict(tipo='bateria', tambor='tom', padrao=[V16, V16, V16, 'x.x.x.x.xxxxxxxx'], vol=.2, rev=.3),
             dict(tipo='melodia', ins=METAL, passos=4, ritmos=['x---', 'x-x-', 'x--x', 'x---'], faixa=(62, 74),
                  vol=.055, rev=.4),
             dict(tipo='arpejo', ins=HARPA, passos=8, padrao=[0, 1, 2, 3, 4, 3, 2, 1], lo=55, dur=3, vol=.05,
                  rev=.35),
             dict(tipo='subida', alvos=[0, 4], compassos=1, vol=.04, rev=.4),
             dict(tipo='bateria', tambor='prato', padrao=V16, vol=.08, fim=True, rev=.4),
         ]),
    dict(id='epica-04', titulo='Travessia', estilo='epica', bpm=100, tom='Mi menor', raiz=4, modo='menor',
         desc='Cordas em semicolcheias que não param, taikos, metais graves e melodia de trompa no clímax.',
         intro=2, fim=2, reps=2, rev=dict(t60=2.4), eco=dict(beats=.75, fb=.2),
         prog=['Em', 'C', 'G', 'D', 'Em', 'C', 'Am', 'Bsus4', 'C', 'D', 'Em', 'Em', 'C', 'D', 'B', 'B'], final='Em',
         camadas=[
             dict(tipo='arpejo', ins=CORDAS_CURTA, passos=16,
                  padrao=[0, 0, 1, 0, 0, 1, 0, 2, 0, 0, 1, 0, 0, 1, 2, 1], lo=52, dur=.6, vol=.055,
                  ganho=rampa(16, .65, 1.0), rev=.3, intro=True, acentos=[1, .55, .7, .55]),
             dict(tipo='bateria', tambor='taiko', padrao='x...x...x..xx...', vol=.36, secoes=S(2, 14), fim=True,
                  ganho=rampa(16, .65, 1.0), rev=.25),
             dict(tipo='bateria', tambor='aro', padrao='....x.......x...', vol=.08, rev=.3),
             dict(tipo='acorde', ins=METAL, lo=43, n=3, vol=.045, rev=.35, ganho=rampa(16, .65, 1.0)),
             dict(tipo='melodia', ins=METAL, passos=8, ritmos=['x--x--x-', 'x-------', 'x--x--x-', 'x---x---'],
                  faixa=(64, 76), vol=.05, rev=.4, secoes=S(8, 8)),
             dict(tipo='baixo', ins=SUB, padrao='R-------', passos=8, lo=40, vol=.11),
             dict(tipo='bateria', tambor='prato', padrao=V16, vol=.08, fim=True, rev=.4),
         ]),
]


# ----------------------------------------------------------------------------- pipeline por faixa
def processar(spec, saida, debug=False):
    t0 = time.time()
    pv_dir = os.path.join(saida, 'previa')
    os.makedirs(pv_dir, exist_ok=True)
    mp3 = os.path.join(saida, spec['id'] + '.mp3')
    pv = os.path.join(pv_dir, spec['id'] + '.mp3')
    with tempfile.TemporaryDirectory(prefix='trilha_') as tmp:
        for plr in (spec.get('plr', 12.5), 11.0, 9.5):
            s = dict(spec, plr=plr)
            tr = Trilha(s)
            mix = tr.render()
            ls, le = tr.loop
            info_dbg = None
            if debug:
                tot = sum(tr.energia.values()) or 1
                X = np.abs(np.fft.rfft(mix.mean(0))) ** 2
                fr = np.fft.rfftfreq(mix.shape[1], 1 / SR)
                voz = X[(fr >= 300) & (fr <= 3000)].sum() / X.sum()
                grave = X[fr < 150].sum() / X.sum()
                info_dbg = {'camadas': {k: round(100 * v / tot, 1) for k, v in tr.energia.items()},
                            'voz%': round(float(100 * voz), 1), 'grave%': round(float(100 * grave), 1), 'GR': round(tr.gr, 1)}
            wav = os.path.join(tmp, 'f.wav')
            escrever_wav(wav, mix)
            e, tipo, extra = para_mp3(wav, mp3, '128k', spec['titulo'])
            if tipo == 'linear' or plr == 9.5:
                break
        # previa: 10 s do meio do loop, comecando num tempo
        beat = tr.bar / tr.comp
        npv = 10 * SR
        ini = ls + max(0, (le - ls - npv) // 2)
        ini = int(ls + round((ini - ls) / beat) * beat)
        ini = min(ini, mix.shape[1] - npv)
        trecho = mix[:, ini:ini + npv].copy()
        fi = int(.3 * SR); fo = int(1.0 * SR)
        trecho[:, :fi] *= np.sin(.5 * np.pi * np.arange(fi) / fi) ** 2
        trecho[:, -fo:] *= np.cos(.5 * np.pi * np.arange(fo) / fo) ** 2
        wpv = os.path.join(tmp, 'p.wav')
        escrever_wav(wpv, trecho)
        ep, tipo_p, _ = para_mp3(wpv, pv, '96k', spec['titulo'] + ' (prévia)')
    x = decodificar(mp3)
    lp = checar_loop(x, ls, le)               # emenda medida no mp3 decodificado
    lp['casamento_db'] = checar_loop(mix, ls, le)['casamento_db']   # casamento no audio exato (sem ruido do mp3)
    with open(mp3, 'rb') as f:
        dados = f.read()
    return {
        'id': spec['id'], 'title': spec['titulo'], 'style': spec['estilo'], 'description': spec['desc'],
        'bpm': spec['bpm'], 'key': spec['tom'], 'durationS': round(duracao(mp3), 2),
        'loopStartS': round(ls / SR, 4), 'loopEndS': round(le / SR, 4),
        'lufs': round(e['I'], 1), 'truePeakDb': round(e['TP'], 1), 'lra': e['LRA'],
        'bytes': len(dados), 'previewBytes': os.path.getsize(pv), 'sha256': hashlib.sha256(dados).hexdigest(),
        '_tipo': tipo, '_plr': plr, '_extra': round(extra, 2), '_gr': round(tr.gr, 1), '_loop': lp,
        '_prev': ep, '_tipo_prev': tipo_p, '_seg': round(time.time() - t0, 1), '_dbg': info_dbg,
        '_fonte': spec,
    }


def _worker(args):
    spec, saida, debug = args
    try:
        return processar(spec, saida, debug)
    except Exception as ex:  # noqa
        import traceback
        return {'id': spec['id'], '_erro': traceback.format_exc()}


CAMPOS = ['id', 'title', 'style', 'description', 'bpm', 'key', 'durationS', 'loopStartS', 'loopEndS', 'lufs',
          'truePeakDb', 'bytes', 'previewBytes', 'sha256']


def tabela(res):
    linhas = ['id               titulo                bpm  tom                    dur(s)  LUFS   TP(dBTP) LRA   '
              'loop(emenda dB / dRMS dB / casamento dB)   previa LUFS/TP']
    for r in res:
        lp = r['_loop']
        linhas.append(
            f"{r['id']:<16} {r['title']:<21} {r['bpm']:>3}  {r['key']:<22} {r['durationS']:>6.2f}  {r['lufs']:>5.1f}  "
            f"{r['truePeakDb']:>6.1f}  {r['lra']:>5.1f}  {'OK ' if lp['ok'] else 'FALHA'} "
            f"{lp['emenda_db']:>5.1f} / {lp['rms_dif_db']:>4.2f} / {lp['casamento_db']:>6.1f}        "
            f"{r['_prev']['I']:>5.1f}/{r['_prev']['TP']:>5.1f}")
    return '\n'.join(linhas)


def main():
    ap = argparse.ArgumentParser(description='Gera as trilhas originais do ContentHub.')
    ap.add_argument('--so', help='ids separados por virgula')
    ap.add_argument('--saida', default=AQUI)
    ap.add_argument('--jobs', type=int, default=2)
    ap.add_argument('--debug', action='store_true')
    ap.add_argument('--sem-catalogo', action='store_true')
    ap.add_argument('--amostras', help='pasta para copiar as previas (<id>_<titulo>.mp3) + LEIA.txt')
    a = ap.parse_args()
    specs = FAIXAS
    if a.so:
        q = set(a.so.split(','))
        specs = [s for s in FAIXAS if s['id'] in q]
        faltam = q - {s['id'] for s in specs}
        if faltam:
            sys.exit(f'ids desconhecidos: {sorted(faltam)}')
    os.makedirs(a.saida, exist_ok=True)
    t0 = time.time()
    res = []
    with ProcessPoolExecutor(max_workers=max(1, a.jobs)) as ex:
        for r in ex.map(_worker, [(s, a.saida, a.debug) for s in specs]):
            if '_erro' in r:
                print(f"[ERRO] {r['id']}\n{r['_erro']}", flush=True)
                continue
            lp = r['_loop']
            print(f"[{r['id']}] {r['durationS']}s  I={r['lufs']} TP={r['truePeakDb']} LRA={r['lra']} "
                  f"modo={r['_tipo']} plr={r['_plr']} GR={r['_gr']}dB extra={r['_extra']}dB  "
                  f"loop={lp}  {r['_seg']}s", flush=True)
            if a.debug and r['_dbg']:
                print('    ', r['_dbg'], flush=True)
            res.append(r)
    total = time.time() - t0
    ordem = {s['id']: i for i, s in enumerate(FAIXAS)}
    res.sort(key=lambda r: ordem[r['id']])
    print()
    print(tabela(res))
    tam = sum(r['bytes'] for r in res); tpv = sum(r['previewBytes'] for r in res)
    print(f"\n{len(res)} faixas em {total:.0f} s | mp3 cheios {tam / 1e6:.1f} MB | previas {tpv / 1e6:.1f} MB")
    fora = [r['id'] for r in res if abs(r['lufs'] - ALVO_LUFS) > .5 or r['truePeakDb'] > TP_MAX or not r['_loop']['ok']]
    print('FORA DO ALVO:', fora if fora else 'nenhuma')

    if not a.sem_catalogo:
        atual = {}
        if os.path.exists(CATALOGO):
            try:
                atual = {t['id']: t for t in json.load(open(CATALOGO, encoding='utf-8')).get('tracks', [])}
            except Exception:
                atual = {}
        for r in res:
            atual[r['id']] = {k: r[k] for k in CAMPOS}
        tracks = [atual[i] for i in sorted(atual, key=lambda i: ordem.get(i, 999))]
        cat = {
            'generatedAt': datetime.date.today().isoformat(),
            'generator': 'estudio/trilhas/gerar.py',
            'license': 'original Vínculo Digital',
            'licenseNote': ('Trilhas compostas e sintetizadas por script, sem samples nem obra de terceiros; '
                            'uso livre nos vídeos dos clientes do ContentHub.'),
            'styles': ESTILOS,
            'tracks': tracks,
        }
        os.makedirs(os.path.dirname(CATALOGO), exist_ok=True)
        with open(CATALOGO, 'w', encoding='utf-8') as f:
            json.dump(cat, f, ensure_ascii=False, indent=2)
            f.write('\n')
        print('catalogo:', CATALOGO)

    if a.amostras:
        os.makedirs(a.amostras, exist_ok=True)
        for r in res:
            shutil.copy2(os.path.join(a.saida, 'previa', r['id'] + '.mp3'),
                         os.path.join(a.amostras, f"{r['id']}_{slug(r['title'])}.mp3"))
        leia = (
            'TRILHAS ORIGINAIS DO CONTENTHUB (amostras de 10 s)\n\n'
            'Todas as faixas foram compostas e sintetizadas do zero por script (numpy), sem samples,\n'
            'loops ou obra de terceiros. Uso livre nos videos dos clientes do ContentHub.\n\n'
            'Aqui estao so as previas de 10 s. As faixas inteiras ficam no repositorio, em\n'
            'estudio/trilhas/<id>.mp3, e o catalogo em src/lib/studio/trilhas-catalog.json.\n\n'
            'Metricas medidas no mp3 final (ffmpeg ebur128, true peak):\n'
            'alvo: -16 LUFS integrado (tolerancia 0,5), true peak ate -1,0 dBTP.\n'
            'loop: emenda dB = salto na emenda vs vizinhanca (clique se > 6 dB); dRMS = diferenca do\n'
            'salto de volume na emenda vs o ponto natural (ambos no mp3); casamento = diferenca entre o\n'
            'fim e o inicio do trecho de loop, medida no audio sintetizado antes do mp3 (mais negativo =\n'
            'mais identico).\n\n'
            + tabela(res) +
            f'\n\nTotal: {len(res)} faixas, mp3 cheios {tam / 1e6:.1f} MB, geracao {total:.0f} s.\n\n'
            'Como regenerar (no repositorio, branch feat/trilhas-e-postar-celular):\n'
            '  python3 estudio/trilhas/gerar.py                       (todas)\n'
            '  python3 estudio/trilhas/gerar.py --so calma-01,alegre-02 (so algumas)\n'
            '  python3 estudio/trilhas/gerar.py --amostras <pasta>      (copia as previas + este arquivo)\n'
            'Precisa de python3 com numpy e ffmpeg/ffprobe no PATH. Seeds fixas: o resultado se repete.\n')
        with open(os.path.join(a.amostras, 'LEIA.txt'), 'w', encoding='utf-8') as f:
            f.write(leia)
        print('amostras:', a.amostras)


if __name__ == '__main__':
    main()
