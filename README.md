# Codeforces Tracker

A live dashboard of any Codeforces profile, straight from the public Codeforces API. It opens on [my profile](https://codeforces.com/profile/Gurjeet_Singh1002), and anyone can type another handle.

**Live:** https://gurjeet-1002.github.io/codeforces-tracker/

## What it shows

- **Profile:** avatar, handle and rank in the rank's colour, rating, max rating and contests.
- **The numbers:** problems solved (out of those tried), submissions, acceptance rate, active days, current streak and best streak.
- **Activity:** a year of daily submissions as a heatmap. Hover a day for its count.
- **Rating over time:** an interactive chart.
  - Every solved problem appears as a dot at the day it was solved and its difficulty, in its rank colour.
  - Your contest rating is drawn on top, with the average difficulty of your last 10 solves as a glowing trend line.
  - Switch each layer on or off, and zoom to All, 1Y, 6M, 3M or 1M.
  - Hover anywhere for a crosshair with the date and rating; hover a point for its details, and click it to open the problem or contest.
  - Pick a **goal rank** (the next three above you) to draw it as a line, with a progress bar of the points left to go.
  - The latest contests are listed under the chart.
- **Solved by difficulty:** a bar for every rating from 800 up, coloured by rank.
- **Topics:**
  - the most-solved tags;
  - **weak topics** (the lowest share of tried problems that got accepted);
  - **next to learn** (common topics with nothing solved yet).
- **Verdicts and languages:** a donut of every submission's result, and the languages used.
- **Recently solved:** the latest new solves, each linking to the problem.

Share a profile with `?handle=name`, e.g. `…/codeforces-tracker/?handle=tourist`.

## How it works

```
codeforces.com/api  ──(fetch)──▶  app.js  ──▶  HTML + SVG on the page
  user.info                       works out solved problems,
  user.rating                     streaks, tags, verdicts…
  user.status
```

1. `app.js` calls three API methods one after another. Codeforces allows about one call every two seconds, so a refused call waits and retries.
2. It goes through every submission, oldest first:
   - it counts **unique** solved problems (by contest and index) and the day each was first accepted;
   - it builds a map of submissions per day (for the heatmap and the streaks);
   - it tallies the tags of tried and solved problems (for the topics), plus verdicts and languages.
3. Each section is drawn by hand: the rating chart, heatmap and donut in SVG, and the bars in CSS. There's no chart library and no build step.

## Run it

```bash
python3 -m http.server 8000      # then open http://localhost:8000
```

## Built with

HTML · CSS · JavaScript · SVG · Codeforces API · GitHub Pages

---

Not affiliated with Codeforces. Made by [Gurjeet Singh](https://github.com/Gurjeet-1002).
