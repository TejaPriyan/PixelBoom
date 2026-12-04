# Inbuilt On-Device AI Architecture (No API Keys)

PixelBloom Studio runs **100% without external AI API keys or cloud uploads**. Every AI feature executes locally inside the browser using pure JavaScript typed arrays, perceptual color math, and 2D/WebGL2 canvas pipelines in `public/js/core/local-ai.js` and `public/js/core/vision.js`.

## Included Inbuilt AI Engines

1. **`removeBackground` (`aiRemoveBackground`)**:
   - Clusters outer border pixels into 6 prototypes in perceptual OKLab space, protects detected portrait faces and high-saliency foregrounds, floods connected background regions with Sobel-like step barriers, fills interior pinholes, and refines alpha hair/contour edges with an $O(N)$ Edge-Aware Guided Filter (`guidedFilterAlpha`).
2. **`erase` (`aiEraseObject`)**:
   - Multi-scale coarse-to-fine Pyramid PatchMatch inpainting: solves global structural continuation on a downsampled pyramid level first for large holes, then synthesizes crisp surrounding texture patches at full resolution.
3. **`inpaint` (`aiMagicReplace`)**:
   - Erases the underlying masked object via `aiEraseObject`, measures surrounding scene luminosity, and composites harmonised procedural elements matching the user's natural-language prompt.
4. **`upscale` (`aiSuperUpscale`)**:
   - Separable **Lanczos-3** ($a=3$) resampling followed by **Iterative Back-Projection (IBP)** against the original capture and halo-clamped local Laplacian micro-detail crispening.
5. **`outpaint` (`aiOutpaintExpand`)**:
   - Horizon- and seam-aware lateral and vertical multi-band texture continuation with cosine boundary feathering and optional atmospheric prompt overlays.
6. **`generateBackground` (`aiGenerateBackgroundData` / `aiGenerateBackgroundCanvas`)**:
   - Parses natural-language color, lighting, and scene cues to synthesize 4-octave FBM skies, sunsets, aurora starfields, mountain silhouettes, marble veins, florals, and volumetric bokeh.
7. **`makeSticker` (`aiMakeStickerData` / `aiMakeStickerCanvas`)**:
   - Synthesizes custom illustrated characters/icons from text prompts and extrudes a smooth circular white vinyl die-cut border via a 2D squared Euclidean Distance Transform.
8. **`colorize` (`aiColorizePhoto`)**:
   - Combines Planckian daylight curves with spatial sky, botanical texture, and portrait midtone priors in OKLab, propagated up to exact object edges via luminance-guided filtering while preserving 100% of original lightness $L$.
9. **`restore` (`aiRestoreOldPhoto`)**:
   - Detects thin bright/dark impulse scratches and dust specks against a local smooth reference, inpaints damage automatically, and neutralizes faded sepia/yellow paper cast via blended percentile auto-levels.
10. **`retouch` (`aiPortraitRetouch`)**:
    - Skin-selective YCbCr mask + 3-band frequency separation that evens mid-frequency blotchiness while preserving high-frequency pore and hair texture.
11. **`writeWishes` (`aiWriteWishes`)**:
    - Deterministic-seed combinatorial NLG engine across 7 languages (`en`, `es`, `fr`, `de`, `pt`, `it`, `hi`) weaving recipient name, relationship, tone, milestone age, shared memories, and personal interests.
