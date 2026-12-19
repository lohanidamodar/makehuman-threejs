# Contributing to MakeHuman Three.js

Thank you for contributing! This project aims to keep MakeHuman's CC0 HM08 base mesh, morphing, rigging, and `.mhclo` wardrobe pipeline clean, zero-bloat, and 100% browser-native in Three.js.

## Strict CC0 1.0 Asset Policy

Every 3D asset (base mesh, morph targets, rig weights, `.mhclo` clothes, hair, and textures) added to `data/` **must be verified CC0 1.0 Universal** (public domain). Do not submit CC-BY, GPL, AGPL, or proprietary assets.

## Local Development

```bash
npm install
npm run serve
# Open http://127.0.0.1:8080/
```

## Verification Before Opening a PR

Run the verification suite and site build to ensure bit-exact HM08 parity, valid morph packs, clean skinning weights, and zero missing wardrobe references:

```bash
npm run verify:wardrobe
npm run build
```

If you have downloaded the raw upstream HM08 assets (`npm run download:base`, `npm run download:targets`), also run the full bit-exact parity checks:

```bash
npm run verify:parity
npm run verify:morph
```

## Adding CC0 `.mhclo` Wardrobe Assets

1. Extract assets via `scripts/expand_cc0_wardrobe.py` (or place a CC0 `.mhclo` + `.obj` + `.mhmat` + texture folder under `data/wardrobe/<slot>/<id>/`).
2. Run `npm run optimize:wardrobe` to prune unused files and convert textures to crisp WebP (`<= 1024px`).
3. Verify every asset refits cleanly on both `Athletic Male` and `Toddler / Baby` with `npm run verify:wardrobe`.
