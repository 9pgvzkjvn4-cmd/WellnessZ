# Yoginama Sandbox: demo runbook

This runbook covers start, create a workspace, run the demo, collect feedback and reset.
It assumes Docker is installed. Everything runs on one machine; no external service is needed.

## 1. Start

```bash
cp .env.example .env        # then set SESSION_SECRET and OWNER_PASSWORD
make demo                   # builds the image, starts it, waits for /api/health
```

Open http://localhost:3000. `make demo` prints the health line:
`{"status":"ok","packages":10,"episodes":92,"readyEpisodes":5}`.

If Docker Hub rate-limits the build, use the public mirror:

```bash
NODE_IMAGE=mirror.gcr.io/library/node:22-bookworm-slim make demo
```

Stop with `make demo-down`. The database stays on the `yoginama-data` volume; media stays in `./media`.

## 2. Sign in as the owner

Go to http://localhost:3000/login and sign in with `OWNER_EMAIL` / `OWNER_PASSWORD` from `.env`
(defaults `owner@yoginama.demo` / `yoginama-owner`). The owner console at `/owner` lists every
workspace, its links, its activity, the feedback inbox and the simulated email outbox.

## 3. Create a workspace for a client

In the owner console, under **Create a workspace for a client**:

1. Client name, for example "Lotus Physio".
2. Kind: Yoga studio, Clinic, Corporate wellness or Individual. This picks the welcome text and sample members.
3. Brand colour. It is darkened automatically if white text on it would fall below 4.5:1 contrast.
4. Packages to offer, and which are included free.
5. **Create workspace**. Two links appear: **Client demo** (member) and **Client admin**.

Links last 14 days. Use **Extend by** to add days, **New member link** for a fresh link.

The three seeded workspaces are ready to use:

| Workspace | Member link | Admin link | Offers |
|---|---|---|---|
| Prana Studio (purple) | `/d/prana-studio-demo` | `/d/prana-studio-admin` | Healthy Back, Calm Mind, Deep Sleep, Foundations |
| Sanjeevani Clinic (green) | `/d/sanjeevani-clinic-demo` | `/d/sanjeevani-clinic-admin` | Healthy Back, Deep Sleep, Heart and Pressure Balance, Sugar Balance, Joint Ease, Foundations |
| Acme Wellbeing (blue) | `/d/acme-wellbeing-demo` | `/d/acme-wellbeing-admin` | Healthy Back, Calm Mind, Deep Sleep, Happy Gut, Foundations |

Every visitor to a link becomes their own guest account, so several people can use the same link at once.

## 4. Run the demo (ten minutes)

| Minute | You do | The client sees |
|---|---|---|
| 0 to 1 | Open their demo link | Their name and colours, the Demo banner, the disclaimer |
| 1 to 3 | Pathway Advisor: tick "Chronic low back pain" and "High blood pressure" | Healthy Back, then Heart and Pressure Balance; a timed sequence with every step marked Keep |
| 3 to 4 | Tick "Pregnant", then "Chest pain" | Steps change to Modify or Skip with reasons; then the plan hides behind "see a doctor first". Untick both |
| 4 to 7 | Open Healthy Back, play Episode 2, jump to "Supine twist", then "Child's pose" | The teacher, soft narration, captions, chapters, the pose card |
| 7 to 8 | Go home | Continue watching, progress bar, saved pathway |
| 8 to 9 | Open Poses and the Free library | 36 poses, 69 free videos with search |
| 9 to 10 | Mock-buy Calm Mind; open the admin link | Package unlocks; engagement summary with no health data |

For Sanjeevani Clinic, mock-buy Heart and Pressure Balance instead of Calm Mind (the clinic does not offer it).

Points to say out loud:

- Advisor answers never leave the browser. Only the package list is saved, if the person chooses to save it.
- Checkout is a mock. There are no card fields and no payment is taken.
- Five episodes are fully produced; the other 87 show an "In production" badge with their outline.

## 5. Collect feedback

Every member page has a **Feedback** button (rating plus comment). After the call, read it in the owner
console under **Feedback inbox**. The **Activity** list shows joins, page views, plays and completions.

## 6. Reset

- One workspace: owner console, **Reset workspace** on its card.
- All workspaces: owner console, **Reset all workspaces**, or `make reset` from the terminal.

Reset restores sample members, progress, purchases and branding to the seed. Feedback and demo links are kept,
so you can still read what the client said.

## 7. Add or re-render an episode

```bash
make voice-models                       # once, downloads the narration voice (about 120 MB)
make episode SLUG=healthy-back-03       # renders to media/episodes/<slug>/ and imports it
```

A person should watch each new episode end to end and confirm every pose is drawn correctly before showing it.

## 8. Troubleshooting

| Symptom | Fix |
|---|---|
| `make demo` stops at "Waiting for the app" | `docker compose logs app` |
| Demo link says the link has expired | Owner console, **Extend by**, or create a **New member link** |
| Port 3000 in use | `PORT=3100 make demo` and open http://localhost:3100 |
| Served over HTTPS | Set `COOKIE_SECURE="true"` and `PUBLIC_BASE_URL` in `.env`, then `make demo` |
