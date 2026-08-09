# Product Specification

Status: Draft 0.2
Phase: Phase 2 art-direction scale kit in progress

## 1. Product statement

Pixme City is an explorable pixel-art city inspired by the atmosphere of New York in 1987. A visitor can pan and zoom through a dense urban world, discover ordinary routines and unusual incidents, follow people and vehicles, and return later to find more details.

The city is a fictional place. Historical cues should feel coherent, but the project is not a literal reconstruction of New York and should not depend on real brands, copyrighted characters, or exact real-world building copies.

## 2. Experience principles

1. **Density over raw size.** Every finished screen should contain multiple readable activities.
2. **Life at several scales.** A visitor first reads districts, then buildings and traffic, then tiny stories.
3. **Coherent 1987 fiction.** Architecture, vehicles, signage, clothing, street furniture, and technology follow one era guide.
4. **Calm observation.** Browsing the city is the main interaction; goals and game mechanics are optional extensions.
5. **Discoverability without clutter.** Details can be inspected, but labels and UI do not cover the artwork by default.
6. **Authored systems.** Reusable behaviors create life, while authored scenes give places identity.
7. **Long-term extensibility.** New districts and stories must not require rewriting the renderer or existing maps.

## 3. Initial audience

- Pixel-art and city-diorama fans
- Visitors who enjoy hidden details and environmental storytelling
- Casual users on desktop browsers
- Future contributors: artists, world builders, writers, and engineers

Mobile support is desirable later, but the first production target is a desktop browser with mouse/trackpad and keyboard.

## 4. Core visitor loop

1. Open the city quickly at a curated landmark.
2. Pan or zoom toward something interesting.
3. Observe an event, character, vehicle, or environmental detail.
4. Inspect it for a short label or story clue.
5. Follow a moving subject or continue exploring.
6. Share a stable location link or return to a saved viewpoint.

## 5. Content hierarchy

The world is designed in nested units:

```text
City
└── District
    └── Neighborhood
        └── Block
            ├── Lots and buildings
            ├── Streets and sidewalks
            ├── Public spaces
            └── Scenes, actors, props, and ambient effects
```

Required place types eventually include:

- Business center and office towers
- Small houses and mixed residential blocks
- Cafes, restaurants, and local shops
- School and kindergarten
- Parks, playgrounds, and plazas
- Streets, alleys, sidewalks, crossings, and transit stops
- Service areas, construction, utilities, and back-of-house spaces

## 6. Functional scope

### First vertical slice

- One small neighborhood of 4–6 blocks
- Camera pan, zoom, and bounds
- Static terrain, roads, buildings, props, and vegetation
- A small number of pedestrians and vehicles
- Daytime only
- Simple inspection interaction
- Deep link to a world coordinate
- Debug overlays for chunks, anchors, footprints, and performance

### Later scope

- Multiple districts and streaming transitions
- Schedules, traffic, public transport, and recurring events
- Time-of-day and weather presentation
- Interior cutaways for selected buildings
- Search, discovery log, and guided tours
- Ambient audio zones

### Explicitly out of scope for the first slice

- Multiplayer
- User-generated map editing
- Fully simulated economics
- Every building having an interior
- Combat or mission systems
- Photorealism, 3D geometry, or free camera rotation

## 7. Non-functional goals

Exact budgets will be established with the technical prototype. Initial targets:

- First meaningful view should appear quickly on a normal broadband desktop connection.
- Camera movement should remain visually smooth in the supported performance tier.
- Only visible and near-visible chunks should consume active rendering/simulation resources.
- A malformed content file should produce a useful validation error, not a broken city.
- A location should have a stable ID and coordinate suitable for links and saved views.
- World files should remain reviewable in source control.

## 8. Content quality rules

Every production block should have:

- A clear primary identity and at least one contrasting secondary use
- Logical pedestrian and vehicle access
- Era-consistent street furniture and signage
- At least three layers of detail: silhouette, street activity, close-up detail
- Several ambient loops and at least one authored micro-story
- No inaccessible visual dead zones unless intentionally used as background

## 9. Success criteria

The vertical slice is successful when a new visitor can explore it without instruction, identify its neighborhood character, discover several distinct activities, and maintain smooth interaction on the agreed reference device.

The larger product succeeds when expanding from one neighborhood to another is primarily a content operation, not a renderer rewrite.
