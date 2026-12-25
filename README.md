# Youth180 opportunities

The opportunity lists used by the Youth180 app. A job runs every day. It collects live listings, removes repeats and expired ones, checks every hand-picked link, and publishes one file:
https://youth180.github.io/opportunities/content.json

## Change a list

Edit `assets/content/content.json` on GitHub and commit. The update runs by itself within a few minutes.
Links must start with `https`. If the file has a mistake, the update stops and the last good version stays live.

- **Hide a live listing:** add its `id` to `blockedIds` in `pipeline/config.json`.
- **See what happened:** open `public/report.md`.
- **Broken links:** an issue opens here when a hand-picked link stops working.

## Sources

| Source | State | Needs |
|---|---|---|
| Hack Club Hackathons | On | Nothing. Credit is shown on each listing. |
| [Simplify and Pitt CSC internships](https://github.com/SimplifyJobs/Summer2027-Internships) | On | Used with Simplify's permission. Credit and a link back are shown on each role. For next year's list, change `repo` in `pipeline/config.json` and the link in `assets/content/content.json`. |
| Adzuna jobs | Off | A free key, stored in Settings, Secrets and variables, Actions, as `ADZUNA_APP_ID` and `ADZUNA_APP_KEY` |
| Greenhouse employers | Off | A list of employers |
| VolunteerConnector | Off | Written permission from them |

The word filter hides senior and adults-only roles. It is a filter, not a guarantee. Never put keys in these files.
