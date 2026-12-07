"""EEG sources. Every source yields raw-uV chunks (channels, samples); the pipeline does the rest.

- ReplaySource:        a whole recording streamed in order (run boundaries reset preprocessing,
                       exactly as in offline training).
- IntentReplaySource:  simulated user. Given the class the user *intends*, streams an unseen trial
                       of that class (from trial start = cue-2 s to cue+4 s) after restoring the
                       preprocessor state saved at that trial start, so the result is identical to
                       continuous streaming. Labels choose *which* trial; the model decides the command.
- (Phase 2) LSLSource for the Emotiv.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Iterator

import numpy as np

from neuronav.data import bci2a


@dataclass
class Chunk:
    data: np.ndarray            # (C, n) raw uV
    t: float                    # stream time (s) of the first sample
    reset: bool = False         # preprocessing must reset before this chunk (new run)
    state: dict | None = None   # preprocessing state to restore before this chunk
    label: int | None = None    # ground-truth class active during this chunk (display only)
    in_mi: bool = False         # chunk lies inside the motor-imagery period (cue..cue+4 s)


class ReplaySource:
    def __init__(self, subject: int, session: str = "E", chunk: int = 25):
        self.rec = bci2a.load_recording(subject, session)
        self.chunk = chunk
        self.fs = self.rec.fs

    def stream(self, start_s: float = 0.0) -> Iterator[Chunk]:
        rec, n = self.rec, self.rec.eeg.shape[1]
        runs = set(int(r) for r in rec.run_starts)
        label_at = np.full(n, -1)
        for c, y in zip(rec.cue, rec.labels):
            label_at[c:c + int(4 * self.fs)] = y
        i = int(start_s * self.fs)
        first = True
        while i < n:
            j = min(i + self.chunk, n)
            # never let a chunk straddle a run boundary
            nxt = [r for r in runs if i < r < j]
            if nxt:
                j = min(nxt)
            lab = int(label_at[i])
            yield Chunk(rec.eeg[:, i:j], i / self.fs, reset=first or i in runs,
                        label=lab if lab >= 0 else None, in_mi=lab >= 0)
            first = False
            i = j


class IntentReplaySource:
    def __init__(self, subject: int, session: str = "E", chunk: int = 25, seed: int = 0,
                 preprocess_cfg=None):
        self.rec = bci2a.load_recording(subject, session)
        self.fs = self.rec.fs
        self.chunk = chunk
        cfg = preprocess_cfg or bci2a.EpochConfig().preprocess
        _, _, self.states = bci2a.preprocess_recording(self.rec, cfg)
        self.rng = np.random.default_rng(seed)
        self._pools: dict[int, list[int]] = {}
        self.t = 0.0  # continuous stream clock across trials

    def _next_trial(self, cls: int) -> int:
        pool = self._pools.get(cls)
        if not pool:
            pool = list(self.rng.permutation(np.flatnonzero(self.rec.labels == cls)))
            self._pools[cls] = pool
        return int(pool.pop())

    def stream_trial(self, cls: int) -> tuple[int, Iterator[Chunk]]:
        idx = self._next_trial(cls)
        rec = self.rec
        a = int(rec.trial_start[idx])
        cue = int(rec.cue[idx])
        b = cue + int(4 * self.fs)

        def gen():
            i, first = a, True
            while i < b:
                j = min(i + self.chunk, b)
                in_mi = i >= cue
                yield Chunk(rec.eeg[:, i:j], self.t, state=self.states[idx] if first else None,
                            label=cls if in_mi else None, in_mi=in_mi)
                self.t += (j - i) / self.fs
                first = False
                i = j

        return idx, gen()
