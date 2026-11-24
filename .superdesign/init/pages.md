# Main views

The assembler combines the shell and section files. Section scripts register views with Helios.addViews.

- Briefings / Weather: app/sections/weather.js and weather.css
  - weather-map.js for the global city map
  - shell/10-core.js for view registration, panel, control and text helpers
  - shell/05-motion.js for expansion motion
- Briefings / Markets (#/briefing/markets and its boards): app/sections/markets.js and markets.css, with markets-boards, markets-chart, markets-mood, markets-quote, markets-real-estate and markets-search. Old #/markets/... hashes redirect here.
- Briefings / Calendar: app/sections/calendar.js and calendar.css
- Command / Overview: app/sections/command.js and command.css. Weather readout registers from weather.js.
- Chats: app/sections/chats-workspace.js and chats-workspace.css, with chats-workspace-chat, -project and -repository.
- Comms (#/comms/<channel>): app/sections/comms.js and comms.css. Channels and DMs where Daniel messages his agents and agents message each other and start subagents.
- Agents / City: app/sections/agents.js and agents.css with agents-art.js
- Projects: app/sections/projects.js and projects.css
- Settings (#/settings/<page>, ⌘,): app/sections/settings.js and settings.css. A hidden section of its own, not part of the Command center; Close or Esc returns to the page it was opened from.

All use shell.html, shell/body.html, shell/15-frame.css, shell/06-themes.css and shell/95-phone.css.
