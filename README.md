# ChronosLearn — Cognitive Assignment Scheduler

**Live App:** https://ziyuey-um.github.io/schedule_optimizer/

A cognitive-science-driven weekly & semester assignment scheduler for students. Given **classes** (with ordered difficulty and recurring 3-month semester schedules), **assignments** (`homework`, `exam`, `presentation` with uncertain delivery dates and per-task splittability), and **limited study blocks**, it computes the optimal completion sequence to jointly:

1. **Maximize memory consolidation** (prioritizing Exams & Presentations and long-term semester retention)
2. **Minimize presentation warm-up time** (across one or multiple uncertain candidate dates $\ge$ deadline)
3. **Minimize total completion time** (accounting for circadian efficiency, cognitive fatigue, and task-switching costs)

---

## Scientific Curves Implemented

- **FSRS Power-Law Forgetting Curve**:
  $$R(t, S) = \left(1 + (0.9^{-1/w} - 1)\frac{t}{S}\right)^{-w}$$
  Models recall decay over time $t$ (days) as a function of memory stability $S$ and decay steepness $w$.
- **Cepeda et al. (2008) Spacing Effect & Sleep-Dependent Consolidation**:
  For $\le 7$-day windows, optimal inter-study lag targets ~10–20% of the horizon (~1–2 days) across nocturnal sleep boundaries, shielding memories against retroactive interference.
- **Ultradian & Daily Deep-Work Fatigue Curve**:
  Models session warm-up, 50–90 min peak efficiency windows, and the ~4-hour/day high-load cognitive ceiling where effective duration inflates—amplified for higher-difficulty classes.
- **Task-Switching & Presentation Warm-Up**:
  Accounts for attention-residue switch costs between unrelated classes/modes and forgetting-driven re-familiarization before presentations.

---

## Run Locally

```bash
npm install
npm test
npm run dev
```

Build production bundle:

```bash
npm run build
```

---

## Publish to GitHub Pages

This repository includes `.github/workflows/deploy.yml` and `base: './'` in `vite.config.ts`:

1. Push this repository to GitHub (`main` branch).
2. Open **Settings → Pages** in your GitHub repo and set **Source** to **GitHub Actions**.
3. Every push to `main` automatically runs `npm test`, builds `dist/`, and deploys to GitHub Pages.
