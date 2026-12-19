# Buildify visual direction

Use a clean custom logo with playful 3D stickers. Keep the existing coral red,
charcoal, and warm white interface. Supporting artwork should come from one
consistent Icons8 3D collection.

## Custom logo

- `public/brand/buildify-mark.svg`: hand-authored geometric B, formed from two
  blocks with arrow-shaped counters. Transparent, single-color, and usable on
  light or dark backgrounds.
- `public/brand/buildify-app-icon.svg`: white mark on a coral app tile.
- `app/icon.svg`: matching browser tab icon, served through Next.js metadata.
- `validation-results/brand-concepts/buildify-direction.png`: local brand preview.

The old robot asset is retained at `public/logo.svg` for recovery. Active app
references use the new mark. Keep the wordmark as live text for crisp rendering.

## Supporting artwork

The landing page uses the Icons8 **3D Fluency** collection: code, idea, save,
and rocket. Exact source URLs and roles are recorded in `icons8.json`, with
the app's source URLs defined in `lib/brand-art.ts`.

All four are unmodified, transparent 100×100 PNGs. A visible, clickable Icons8
credit is included in the landing footer. Artwork is decorative with empty
alternative text; controls keep their existing small icons and readable labels.

The source PNGs are referenced through Next.js image optimization and an exact
four-path remote allowlist. Original third-party files are not added to the
public repository. Local inspection copies stay in ignored validation output.

Icons8 MCP is configured locally as `icons8mcp`, but the previous sign-in
callback expired and its tools remained unavailable in this session. These
previews were retrieved through Icons8's public PNG CDN, not through MCP.

Reference: https://developers.icons8.com/docs/mcp
Free PNG attribution: https://icons8.com/license
