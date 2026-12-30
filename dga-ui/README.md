# dga-ui

An independent, framework-agnostic DGA Web Components library. The Figma file is the source of truth for component names, variants, states, and design values.

## Pull Figma data

Create a read-only Figma personal access token with `file_content:read`, then put `FIGMA_ACCESS_TOKEN=...` in `dga-ui/.env` or set it in your environment. Pull a file with:

```sh
npm run figma:pull -- <figma-url>
```

You can also pass a file key, `--nodes id1,id2`, `--out figma`, `--images`, and `--scale 2`. Raw responses, normalized component/style JSON, and optional reference PNGs are written under `figma/`. Components come next.
