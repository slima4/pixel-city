# NW shophouse style board prompt

Mode: built-in image generation, precise-object-edit

Inputs:

1. `blockout-nw.png` — immutable geometry and registration target
2. First image-generated material study — style reference only

Prompt:

> Paint professional pixel-art materials and details directly onto Image 1 while preserving its geometry exactly. Image 1 is the immutable edit target and registration template. Image 2 supplies only the approved brick, trim, roof, glass, metal, palette, and pixel-detail style.
>
> Match Image 1 pixel-for-pixel in camera, framing, scale, ground contact, outer silhouette, roof outline, parapet thickness, storey division, tank size and location, open tank supports, two roof vents, thin pipe, and every opening rectangle. The screen-left upper facade must retain exactly five windows. The screen-right upper facade must retain exactly four windows. Each ground facade must retain exactly three large glass bays and one door in the same positions and sizes shown in Image 1. Do not merge, split, move, resize, add, or remove openings.
>
> Use aged red-brown brick courses; cream stone parapet, cornice, lintels and sills; charcoal tar roof seams; dark teal glass with restrained reflections; dark steel supports; warm amber light in only a few existing upper windows; and subtle grime and utility details that stay inside existing surfaces. Render crisp deliberate hand-crafted pixel art with a limited palette, precise 2:1 isometric edges, hard pixel clusters, no antialiasing, blur, smooth gradients, painterly treatment, or 3D-render look.
>
> Use a perfectly flat solid `#00ff00` chroma-key background with no shadow, gradient, texture, floor, or reflection. Never use `#00ff00` on the asset. Avoid text, signage, logos, watermarks, cast shadows, sidewalks, people, vehicles, plants, awnings, balconies, fire escapes, exterior stairs, extra pipes, extra roof equipment, extra doors or windows, and cropped edges.

The generated study establishes palette and material language only. It is not a production sprite because image generation changed structural registration. `beauty-nw.v1.png` applies the selected language deterministically over the approved geometry and receiver silhouette.
