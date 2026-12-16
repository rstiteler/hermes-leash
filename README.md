# Leash

A Hermes Desktop plugin that puts you in control of what your agents can do. It adds a **Leash** page to the sidebar with real switches for every Hermes profile on your machine.

## What it does

- **One column per profile.** Leash reads your Hermes profiles and shows each as a column (up to 6).
- **Leash length.** Short, Standard or Long sets several tools at once for an agent, after you confirm.
- **Shell approvals.** For each agent, choose Ask every time, Ask when risky, or Never ask.
- **Tool switches.** Turn shell, files, Python, mouse and keyboard control, web, browser, connected accounts, agent messaging, memory, skills, scheduled jobs, helper agents and kanban on or off. Any other toolsets appear under "Other tools."
- **Scheduled jobs.** Pause or resume each job.
- **Pause everything.** Turns off risky tools for every agent, pauses scheduled jobs and makes every command ask. Resume restores exactly what was on before.
- **Outside-change alerts.** If something changes these settings without going through Leash (including an agent), you get a notice with "Undo these changes" or "Keep them," plus a status-bar badge.
- **Standing rules.** A place to write the things your agents must never do.
- **Log.** Every change made through Leash, with a timestamp.

## Install

In a terminal:

```
hermes plugins install rstiteler/hermes-leash --enable
```

Then in Hermes Desktop, open **Settings → Plugins**, find **Leash** and switch it on. Hermes installs plugins from GitHub turned off in the app until you enable them. **Leash** then shows up in the left sidebar with a shield icon.

## Updates

Hermes checks installed plugins for updates on its own. To update right away:

```
hermes plugins update leash
```

To have Hermes apply updates automatically, see `hermes plugins auto-update --help`. After an update, reload desktop plugins.

## Know the limits

- Changes save to each profile's settings and apply to **new** chats. Chats already open keep their tools until you start a new one.
- Standing rules are only instructions. Hermes doesn't hard-block them, so copy them into each agent's `SOUL.md`. The switches are the real control.
- An agent with shell or mouse-and-keyboard access could still change settings around Leash. Leash flags that as an outside change but can't prevent it. The Standard preset turns mouse control off, which closes the easiest path.
- Leash state (baseline, pause snapshot, rules, log) is stored per machine by Hermes plugin storage. Nothing leaves your computer.

## License

MIT
