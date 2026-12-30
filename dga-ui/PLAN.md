# DGA UI Library Plan

Dec 30, 2026 · @Mohammed

## Goal

Build our own DGA component library from the DGA Figma source: a ready package you install and import, with every component carrying all its Figma styles and states built in.

```js
import 'dga-ui/button';            // or: import { DgaButton } from 'dga-ui';
```
```html
<dga-button variant="primary" size="large" disabled>Send</dga-button>
```

- **Any website can use it** (Angular, React, Vue or plain HTML), now and in future projects.
- Figma is used **once, at build time**: pull all states, build each component from them, confirm with a picture test. Using the library never runs Amon, reads DGA documents or checks Figma.
- Amon integration is **later, not now** (step D5).

No Figma MCP and no paid Figma plan: we read Figma through the REST API with a personal access token, which works on the free plan.

## Decisions (owner, Dec 30, 2026)

- **Technology:** Web Components (custom elements), framework-agnostic. Angular wrappers can come later.
- **Location:** its own folder and git repo (`D:\dga-ui`), fully independent of Amon, to use in any project and first in the owner's new work (owner, Dec 30, 2026). It was started inside Amon-CLI on `feature/dga-ui` and is moved out with its history after D1.
- **Token:** `FIGMA_ACCESS_TOKEN` in `dga-ui/.env` (git-ignored) or as an environment variable; never Amon's `.env`.
- **Started:** planning in parallel with the Phase 3 smoke run.
- **Figma is the single source of truth.** DGA docs, guides and the old DGA Angular packages (`@dga/core`, `dga-design-system`) are not used (owner, Dec 30, 2026). Names, states, sizes, colors and spacing come only from the Figma file.

## Rules

- The Figma token is never pasted in chat, printed, logged or committed. It lives in `dga-ui/.env` as `FIGMA_ACCESS_TOKEN` (git-ignored) or an environment variable, read-only scope `file_content:read`.
- Figma data pulled from the API is saved under `dga-ui/figma/` (JSON + reference PNGs) so work and tests never depend on the network.
- Every component: all Figma states, keyboard support, screen-reader labels, **RTL and Arabic**, and a test.
- New dependencies (for the library or its tests) need an owner gate, like in Amon.
- Tick finished steps here with `- [x] ✅` and the commit hash.

## Structure

```
dga-ui/
  PLAN.md
  package.json          # its own package, no runtime dependency on Amon
  figma/                # pulled data: file JSON, components, styles, PNG per state
  scripts/figma-pull.js # REST extraction (Node built-in fetch, no dependency)
  tokens/               # tokens.json + tokens.css (CSS variables)
  src/components/       # <dga-button>, <dga-input>, ...
  manifest/dga-manifest.json  # per component: tag, props, states, events, examples (HTML + Angular usage)
  docs/                 # preview page with every component and state
  tests/
```

## Steps

### D0. Inputs from the owner
- [ ] Figma file link(s) for the DGA components (file key + node ids of the component pages).
- [ ] Figma personal access token added to `.env` as `FIGMA_ACCESS_TOKEN` (read-only).
- [ ] Which Figma pages/frames hold the components (the component list is read from Figma itself).
- [ ] Check whether the DGA file keeps colors/spacing as **Variables**. The REST Variables API is Enterprise-only; if they are Variables, export them once with a free plugin into `dga-ui/figma/variables.json`.

### D1. Figma extraction script
- [ ] `scripts/figma-pull.js <fileKey> [nodeIds]`: reads the file with the token, saves the raw JSON, lists every component set and its variants (variant properties = states such as `State=Hover`, `Size=Large`), component properties (text, boolean, instance swap), and the color/text/effect styles; downloads a PNG per variant via `/v1/images`. Handles rate limits (429 with retry-after) and never prints the token.
- [ ] Output `figma/components.json` (normalized: component → variants → properties, sizes, colors, typography, spacing, radius, border, shadow, icon) and `figma/styles.json`.
- [ ] Tests with saved fixture JSON only (no network).

### D2. Tokens
- [ ] `tokens/tokens.json` from the styles (and `variables.json` if needed): color, typography, spacing, radius, shadow, with DGA names.
- [ ] `tokens/tokens.css` as CSS variables, light theme first; RTL-safe (logical properties).
- [ ] Owner gate: test/dev tooling for the library (DOM test runner such as happy-dom or jsdom, Playwright for picture comparison, optional Storybook).

### D3. Core components, one per commit, each with all states
- [ ] Button (variants, sizes, disabled, loading, icon)
- [ ] Text input (label, hint, error, disabled, prefix/suffix)
- [ ] Text area (counter, error, disabled, resize rules)
- [ ] Dropdown / select (keyboard navigation, search if in Figma, error, disabled)
- [ ] Checkbox and radio
- [ ] Then the rest of the owner's list in priority order (alerts, cards, tabs, modal, table, header/footer, pagination…)

Each component: form participation (`ElementInternals`) where it is a form field, events (`change`, `input`), attributes and properties, ARIA, focus ring, RTL, and a picture comparison against its Figma PNG.

### D4. Manifest and preview
- [ ] `manifest/dga-manifest.json` generated from the components: tag, props, states, events, slots, examples, the Figma component it comes from.
- [ ] `docs/` preview page with every component and state, LTR and RTL.

### D5. Plug into Amon (later, not now; owner, Dec 30, 2026)
- [ ] Amon's DGA tools read `dga-manifest.json` (replace the current tag-only matching in `services/dgaApply.js` and the Angular-only `generate_dga_component`).
- [ ] Figma-to-page: `read_figma_design` output mapped to library components.
- [ ] **DGA migration workflow:** scan the whole project (every folder and framework), map each UI element to a DGA component/token, propose a page-by-page plan for approval, apply with `edit_file` (diff per change), and report what is left.

## Done when

- Every component in the owner's list exists with all its Figma states, passes its tests and picture comparison, and works in plain HTML, Angular and React demo pages, LTR and RTL.
- Amon converts a sample non-DGA page to DGA using the library, with every change approved through a diff.
