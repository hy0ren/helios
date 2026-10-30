# Helios identity

Daniel selected concept **07** (bottom row, second column) from the ten refinements of the original interlocking solar mark on October 30, 2026. The source was a GPT Image Gen exploration; production artwork is a clean vector reconstruction of that specific silhouette, not a new generated variation.

- `helios-mark.svg`: transparent master, 256×256 viewBox, four closed curved paths. Muted copper `#BB682F` and warm ivory `#F4EBDD`; CSS variables allow the ivory to become charcoal on Apollo's light surface.
- `helios-app-icon.svg` / `.png`: the mark on a dark rounded tile, 1024×1024 PNG with transparent outer corners. Used for Electron's window and macOS Dock icon.
- `helios.icns`: native macOS iconset with 16–1024px representations, embedded in the native Helios.app bundle.
- `helios-tray.svg` / `.png` / `helios-tray@2x.png`: an icon-only, monochrome macOS menu-bar template, 18 points with 18px and 36px Retina representations. macOS supplies the correct contrast for light/dark menu bars.

The app assembler embeds the mark and favicon into the generated HTML, so file previews and the brain-served app share the identity without new network requests. The existing Helios/Luna/Apollo wordmark lettering and animated voice orb retain their roles.

Regenerate native formats on macOS using built-in `sips` and `iconutil`, with no added dependencies:

```sh
PATH=/opt/homebrew/opt/node@24/bin:$PATH node tools/brand/build.mjs
python3 app/assemble.py --out app/dist/index.html
```

`PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run desktop` builds and opens `~/Applications/Helios.app`, which has its own Helios bundle identity and Finder/Dock icon. The vendor Electron binary is left untouched. See `desktop/README.md` for native build and launch details.
