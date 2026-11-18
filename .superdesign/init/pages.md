# Main views

The assembler combines the shell and section files. Section scripts register views with Helios.addViews.

- Briefings / Weather: app/sections/weather.js and weather.css
  - weather-map.js for the global city map
  - shell/10-core.js for view registration, panel, control and text helpers
  - shell/05-motion.js for expansion motion
- Command / Overview: app/sections/command.js and command.css. Weather readout registers from weather.js.
- Briefings / Calendar: app/sections/calendar.js and calendar.css
- Agents / City: app/sections/agents.js and agents.css with agents-art.js
- Projects: app/sections/projects.js and projects.css
- Settings: app/sections/settings.js and settings.css

All use shell.html, shell/body.html, shell/15-frame.css, shell/06-themes.css and shell/95-phone.css.
