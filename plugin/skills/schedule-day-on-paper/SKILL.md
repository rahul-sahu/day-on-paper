---
name: schedule-day-on-paper
description: Set Day on Paper to make and print the reader's paper every morning at a time they choose, using the assistant app's own scheduled tasks. Use when they ask to get their Day on Paper every morning, daily, on weekdays or at a set time, or to change or stop that schedule.
---

# Schedule Day on Paper

The reader wants their paper printed every morning without asking. Your app's scheduler runs a
task on their computer at the time they pick, and that task makes the paper with the
`day-on-paper` skill and prints it. Each run starts fresh and nobody is there to answer
questions, so everything the run needs goes into the task's instructions.

## Steps

1. **Check setup.** If you can't see the `day-on-paper` tools, set up the server first, as step 0
   of the `day-on-paper` skill says, and ask the reader to restart this app before you schedule
   anything, so the morning run has the tools. Then call `get_reader_profile`. If it returns `first_paper`, ask its questions and
   save the answers first, as step 6 of the `day-on-paper` skill says. A scheduled run can't ask them.
2. **Ask the time.** If they haven't said, ask in one short message what time the paper should
   print, and whether every day or weekdays only. Use their local time.
3. **Pick the printer.** Call `list_printers`. Use the system default if there is one. If there are
   several and no default, ask which one. If there are none, tell them the paper will be saved as a
   PDF each morning but not printed, and carry on.
4. **Make one paper now.** Make today's paper with the `day-on-paper` skill while the reader is
   here, so any permission prompts appear now. Ask them to choose "Always allow" for the
   day-on-paper tools and their calendar tools, so the morning run doesn't stop and wait. Print it
   only if they want a test copy.
5. **Create the scheduled task** with your app's own scheduler. It must run on this computer: the
   day-on-paper server and the printer are here, and a cloud task can reach neither.
   - **Claude Desktop** (Code tab or Cowork): create a local scheduled task ("Only on this
     computer"), Daily or Weekdays at their time.
   - **ChatGPT or Codex desktop app:** create a scheduled task that runs on this computer, not a
     cloud or team task.
   - **No scheduler you can create** (Claude Code in a terminal, a web or phone app, Grok): tell
     the reader in one line that this app can't run it on a schedule. On a Mac they can use the
     standalone app's `npx -y day-on-paper@latest schedule HH:MM` instead, which needs a local model
     or a Claude API key (see the Day on Paper README). Stop here.

   Name the task "Day on Paper". Use these instructions, with the blanks filled in:

   ```
   Make today's Day on Paper, using the day-on-paper skill and the day-on-paper tools, and deliver
   it the way get_reader_profile's `delivery` says (print, show it here in the chat, or both).
   Print to: <printer name, or "the default printer">.
   If printing fails, call show_newspaper so the paper is waiting in this chat.

   This run is unattended. Don't ask questions or wait for answers. If something is missing, such
   as the calendar or the news, make the paper without it.
   If the local time is more than 3 hours after <HH:MM>, the computer was asleep at print time:
   make the paper and show it with show_newspaper, but don't print it.
   Only make and deliver the paper. Don't send messages or emails, and don't change any settings.
   ```

6. **Tell the reader** in a few lines: the time and days, the printer, and that the paper prints
   only while the app is open and the computer is awake (in Claude Desktop, "Keep computer awake" in
   Settings helps, but closing a laptop's lid still puts it to sleep). Say they can change the time
   by asking you again, and pause or delete the task on the app's Scheduled page.

## Changing or stopping it

- To change the time, printer or days, update the existing "Day on Paper" task rather than making a
  second one, so it never prints twice.
- To stop it, pause or delete that task. To change the paper itself (name, city, interests,
  puzzles, quotes), call `save_reader_profile`; the schedule needs no change.
