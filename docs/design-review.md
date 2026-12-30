# Design review

This review uses a temporary empty vault and a virtual passkey. It does not inspect personal data. The screenshot sweep covers registered live pages; it is not a substitute for reviewing populated pages, every dialog, or physical devices.

## Changes

- Added an optional AMOLED palette, alongside the existing Helios, Luna, Apollo and clock-driven themes. The appearance screen previews all five choices, and the rail and phone theme menus share the same list.
- Added persistent compact, comfortable and spacious spacing for shared list rows and groups. This is not a global density system: bespoke layouts retain their own spacing.
- Removed the busy-control breathing animation when the system requests reduced motion.
- Let Calendar controls and Agent City building controls wrap at narrow widths, and prevent building illustrations from forcing horizontal overflow. Made the main scroll region keyboard reachable, including after closing Settings.
- Expanded the visual audit to eight viewport sizes and made it close the Helios drawer before capturing smaller viewports. It checks list-density persistence, theme persistence, the sidebar shortcut from the scroll region, horizontal overflow, and automated axe rules on each registered page.

## Evidence

The earlier sweep captured 105 pages at 320, 390, 430, 768, 844 landscape, 1024, 1440 and 1920 pixels in `/tmp/helios-next/before-all` and `/tmp/helios-next/after`. A subsequent fixture run captured 108 pages, including the new About page, under `/tmp/helios-next/current3`. Screenshots are temporary diagnostic artifacts, not a durable image archive. The 320px About page was separately captured with the drawer closed in `/tmp/helios-next/about`; its version details wrap and its update-check button remains visible. Appearance at 390px shows five distinct previews and all density controls without clipping (`/tmp/helios-next/current3/390-settings-appearance.png`).

The earlier sweep found Calendar overflow at 320px, Agent City building overflow at 320px and 844px, and a keyboard focus issue on empty Career pages. The fixes above address those causes. The 320px building and Calendar pages and the 844px building layout need to remain in the regression sweep because their available content width is smaller than the viewport.

## Limits and follow-up

- A screenshot set and automated axe scan do not establish accessibility compliance. Screen-reader behavior, browser zoom, all interaction states, real phone and tablet hardware, and populated data need manual review.
- The sweep captures registered pages, not every menu, dialog, loading state, or combination of theme and density. Theme contrast is sampled on the Connectors recommendation page, not every component. There is no completed comprehensive audit of every animation or measured animation performance.
- Dashboard layout customization, navigation favorites, command palette, and companion work are tracked separately from this review.
- This review does not certify the release workflow or real update installation.

## Verification results

The extended sweep completed 108 registered pages at each of eight viewport sizes with the drawer closed on smaller screens. It found no horizontal overflow and one intermittent contrast finding: at 1440px, the About page's update-check button was measured at 4.11:1 while a check was in progress. A separate focused About run passed; the full sweep still exits nonzero and this finding needs investigation. Its record is `/tmp/helios-next/current3/issues.json`. A focused run of Calendar, Career and Agent City at 320px and 844px passed, including keyboard and reduced-motion checks. The `calendar.mjs`, `settings-live.mjs`, `ui-sdk.mjs`, `desktop/companion.test.mjs`, and `desktop/test.mjs` suites passed. The wider project verification belongs to the integration pass.
