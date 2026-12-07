# Opaque text overlays

Owner rule: a text-bearing floating panel is fully opaque. Scrims may still dim. Keep the existing tint and geometry.

Reuse:
- overlay panel material: REUSE `--wz-panel`

Extend the existing app overlay selectors with opaque backing only. No new component implementation.

## Serving source

- Source: `wisdom_wizardapps-wisdom-1:/app/static (image sha256:f22204d3a444eb46be4f39f23014ce67dec5091010121b1980227dd31feddaa1)`
- Base commit: `6d51d4b08ceb3969480971196e743fb952f96ddd`
- Evidence: Running Runtipi container labels identify source revision 6d51d4b; docker-copied static CSS all matches it byte-for-byte. The old ~/apps/wizard-wisdom is not live.

## Pixel regression

Browser: Chromium / Playwright on the build worker; synthetic CSS-only fixtures; all network requests aborted. No private API or user data.

Five skins (nebula/grove/tide/ember/signal), hosted (`html.wz-hosted` plus the production `data-wz-hosted` marker) and standalone, plus a token-free standalone fallback. Each panel interior must render identically over loud text versus nothing. Exact screenshot byte equality, no tolerance. `will-change: transform` retains the raster layer to stabilize gradient dithering; no panel fill or visible opacity is replaced by the fixture.

- Same final test against unmodified baseline CSS: **15 failing comparisons / 66** (expected failure).
- Patched CSS: **0 failing comparisons / 66**.
- Baseline leaking selectors: `{".sheet": 5, ".wb-hlpop": 5, ".wb-sheet-card": 5}`.

```sh
NODE_PATH=<playwright-modules> TOKENS_CSS=<shell-web/kit/wizard-tokens.css> \
  QA_RESULT=after.json node tests/opaque_overlays_browser.cjs
# Negative control: point SOURCE_ROOT at the original CSS tree.
SOURCE_ROOT=<baseline> NODE_PATH=<playwright-modules> \
  TOKENS_CSS=<shell-web/kit/wizard-tokens.css> QA_RESULT=before.json \
  node tests/opaque_overlays_browser.cjs
```

Raw receipts are retained on the build worker under `<receipt dir>/before.json` and `after.json`. Only CSS, this test, and this note changed.

## Bars (wisdom#31)

The sticky top bar (`.topbar`), the Library/Collections view tabs (`.wisdom-views`) and the nav bar (`.nav`, fixed on
phones) carry text too. They keep their tint, but paint it over `--app-panel`
(`var(--wz-panel, var(--wz-base, var(--bg)))`, defined once on `:root` in base.css) with backdrop blur off, hosted
and standalone. The test adds these three bars and two `sent-*` cases with exactly the tokens the shell's app client
sends when hosted (transparent canvas, near-transparent surfaces, overlay `rgba(28,19,58,.72)`, no `--wz-panel`),
dark and light, which run even without `TOKENS_CSS`. The pointer is moved off the panel before the shots (it starts
at 0,0, over a fixture's first link, and the hover fade made the shots differ). The stale `.wisdom-offline` fixture
was dropped: that panel no longer exists (offline.js renders a visually hidden status line).

- Before (main): 39 failing comparisons / 104, all `.topbar`, `.wisdom-views`, `.nav`.
- After: 0 / 104.

## Deployment handoff — NOT performed

Rebuild the current Runtipi Wisdom image on the build worker with only static/wizard-appearance.css changed; update the image in the installed app's compose file and promote/recreate through Runtipi, preserving the existing data/library mounts. Static files are baked into /app/static, not bind-mounted.

Do not promote the entire branch over live code: the branch deliberately starts at the serving revision. Apply only the CSS delta to preserve later or owner-specific release work.
