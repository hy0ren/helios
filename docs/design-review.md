# Design review

The page sweep uses a temporary vault and a virtual passkey. Separate feature suites populate records, open dialogs and navigate by keyboard. No personal data is needed.

## Changes

- Added an optional AMOLED palette, alongside the existing Helios, Luna, Apollo and clock-driven themes. The appearance screen previews all five choices, and the rail and phone theme menus share the same list.
- Added persistent compact, comfortable and spacious spacing for shared list rows and groups. This is not a global density system: bespoke layouts retain their own spacing.
- Removed the busy-control breathing animation when the system requests reduced motion.
- Let Calendar controls and Agent City building controls wrap at narrow widths, and prevent building illustrations from forcing horizontal overflow. Made the main scroll region keyboard reachable, including after closing Settings.
- Expanded the visual audit to eight viewport sizes and made it close the Helios drawer before capturing smaller viewports. It checks list-density persistence, theme persistence, the sidebar shortcut from the scroll region, horizontal overflow, and automated axe rules on each registered page.


- Kept a single Add action when a social circle is empty. Kept About version information aligned with the page heading without another boxed display.
- Adjusted Apollo's text colors for attention and destructive actions. The former white label on hover blue measured 3.11 to 1 after the shared brightness filter. The new hover color passes 4.5 to 1 in all four palettes.
- Reduced loading placeholders to three opacity pulses. Shared reduced-motion rules also cover pseudo-elements. Busy controls and voice feedback retain a visible state.
- The floating button tries the other corner and two higher rows when a control occupies its position. It yields when no tested position fits. Appearance controls let the owner choose the left side or hide it.

## Evidence

The baseline covered 105 live pages. The integrated sweep covered 113 pages
at each of 320, 390, 430, 768, 844 landscape, 1024, 1440 and 1920 pixels.
Each width includes three additional palette captures of Recommended.
The audit checks horizontal overflow, prototype data, accessible names,
contrast and other axe rules. The six saved pixel references cover the
Recommended row in Helios, Apollo and Luna at 390 and 1440 pixels.

Inspection of phone and desktop contact sheets identified duplicate social
actions. Earlier runs revealed Calendar and Agent City overflow, missing
names during timeline initialization, a Career focus issue and low contrast
on the About action while checking. These cases are covered by the route
audit and feature tests. The keyboard check waits for the desktop sidebar
label after the viewport changes from phone width. The favorites test waits
for the destination page before using the button shared by both pages.

The motion review covered the shell, feedback, loaders, voice, calendar,
weather, chat and working-agent loops. The navigation fixture checks frame
intervals, transition cleanup and zoom at 125%. The longer soak exercises
the reduced-motion path that previously kept old canvases alive. See
[measurements](upgrade/performance.md) and the [review guide](upgrade/verification.md).

## Limits

The full sweep checks the default palette. Alternate palettes and populated
states have targeted coverage. Browser fixtures do not certify every
combination of focus, density, theme, data and device. Review VoiceOver,
battery use, actual touch targets and voice hardware on the intended devices.
