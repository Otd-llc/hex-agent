# Design rubric

What makes a Hex Cluster build good, written for people and for future agent
work: the frozen agent's instructions do not include it (src/agent.mjs), so
demo briefs carry the design they need. Each owner review round adds to it.

Three kinds of rule live here and are kept apart on purpose:

- **A. Engineering constraints**: the configurator enforces them, or a
  printed part would not fit or drain. Breaking one is a defect.
- **B. Design guidance**: taste. Breaking one makes a build weaker, not
  wrong. These are never turned into safety rules or hard gates.
- **C. Where each rule came from**: the owner's sandbox reviews in this
  project, or design knowledge observed in OTD's existing (private) catalog
  pipeline. Pipeline-derived lines are marked **[catalog]** and are
  paraphrased observations, not copied code or configurations.

Nothing here certifies strength, drainage performance or print quality. The
configurator checks fit and collisions only.

## A. Engineering constraints

- Full bases cannot stand on half bases (`KIND_MISMATCH_BELOW`): above a
  half cell goes another half cell. *[configurator]*
- A tall column is one fused base (`place` with `storeys: 2|3`), and its bin
  is keyed on the top storey with a depth suffix (`-x2`, `-x3`); a one-storey
  part has no suffix. *[configurator; catalog]*
- Every living-plant bin is a drain variant. *[catalog]*
- Plant depth follows bin depth: one storey (about 69 mm of soil) suits
  seedlings, microgreens and succulents; most crops want two storeys; deep
  crops want three. The largest bin holds about 4.5 L, so full-size tomatoes
  and peppers belong in pots, not bins. *[catalog]*
- A pot wider than a bin's inner opening (about 126 mm for a full bin) perches
  on the rim: big pots stand on lids or the floor, never on an open bin.
  *[catalog]*
- Pockets, ports and notch parts never sit over a planter's rim (they
  clash). *[catalog]*
- Every drawer must open (`setDrawerOpen` accepted). *[checked in code]*
- A joint bolt locks every load surface; notch and bay parts count as locks.
  *[catalog; configurator LOOSE_BODY]*
- A straight run of half cells cannot be locked: no joint bolts are offered
  between them and side connectors clash. *[observed round 3]*
- Notch planters stand at ground level, one tall part per site. Stacked
  single notches roof the one below, which then cannot be planted.
  *[observed round 3]*
- Above three storeys, a column is a second fused part stacked on the first
  (`place` at level 3); its planter takes the top part's depth. *[observed
  round 3]*
- **A made part keeps the system's keep-outs** (hex-core states them for a
  changed bolt bin, `crates/hex-cad-record/src/recipe.rs`): nothing added in
  a bolt's access corridor (radius 7.5 mm about each bolt, x ±15, z 18, 62,
  98, 142, 178, 222, the same at S, M and L, across the whole cavity: the
  driver goes in from the tray), nothing in the joint region, everything
  inside the cavity's walls less 1.2 mm. A part made outside the kernel has no
  record and no proof: make it in hex-core. *[tool rack review, 2026-11-26:
  the shelf sat on 3 of 12 bolts]*
- **A holder bolt-on is a recipe hex-core judges** (hex-core #187): read the
  bin's free space first (`hex-cad free-space <bolt bin> --size S|M|L`: the
  footprint, cavity, floor, top and every keep-out), then write its pads and
  pockets as recipe `solid` changes on any plane and its edge breaks as
  `chamfer` changes, and let `hex-cad build --recipe` give the verdict before
  anything is built. By the owner's rulings a holder may join its bin's walls
  and rise above the mouth; it stays inside the tub's outline less 1.2 mm and
  under the part's top, and never enters a bolt corridor or the joint.
  *[owner, 2026-11-26; built 2026-11-27]*
- **A part that holds things is checked with the things in it.** Each held
  object is a true-size model with its key points (pivot, centre of mass,
  grip). Its whole path in and out is swept at its working angle, comparing
  positions, not widths; it rests on a seat at least 1 mm a side, square to
  the axis it is pushed along; its centre of mass hangs below the support or
  stands over a base wide enough. The space the held objects take is the
  part's: claimed, or kept inside the part. *[tool rack review: two tools
  could not go in, the pliers sat on a 0.45 mm lip, tools reached into the
  storey above]*
- **The agent asks for a holder with `design_holder`** (`--features=+holders`): the
  tools, the edge bolt bin and the size; hex-core's holder family
  (`hex-cad holder --fit`, the Rust layout) makes it, drops each tool it cannot hold with the
  reason, and the build gate proves the rest. The family's rules (pads off the mouth's
  fold, the notch open over the rim, every tool inside the walls on its way out) are its
  own; the agent reports what was held and what was dropped. *[hex-core #189, 2026-11-27]*
- **That check is `hex-cad held`** (hex-core `crates/hex-held`), against the
  built STL with the tools hex-core vendors (`fixtures/held`). A tool passes
  when it rests within 0.5 mm of where it was placed, touches on opposite
  sides, comes straight out along its axis, and, by how it is held: in a
  pocket or slot it tips no more than 8 degrees about the edge it bears on;
  in a pocket it stands on both handle ends (contacts more than 5 mm either
  side); on a fin its saddle stops it within 4 mm front and back. `--space`
  adds which bolts a loaded tool blocks: none is the bar. The tools' sizes
  are their models', made from listing photos: a fit is not promised until a
  real tool has been measured. *[tool rack v3, 2026-11-26/27]*

## B. Design guidance

### Purpose
- One purpose and one setting per build, stated in one sentence a viewer can
  check by opening the build (a kitchen windowsill, a sunny patio, a desk).
  *[owner R1: "Is it meant to display books? Potted plants? Inside,
  outside?"; catalog: every variation has a one-sentence note]*
- No tool walls. *[owner R1]*
- Find the use before the geometry: daily grab or storage? A part that fits
  perfectly can still be useless. *[owner on the bench tool tray: "The tray
  is interesting, but I don't really see that as useful"; they wanted tools
  at hand, standing up and seen]*

### Shape
- One recognisable silhouette: a staircase, a pyramid, a spiral, a ring, a
  slim trough. Irregular piles of cells read as "odd". *[owner R1]*
- Height is the organising idea, and every tier is used. *[owner R2 picks]*
- Flat walls: half cells on the flanks with the cut face outward.
  *[catalog]*
- Prefer tall fused columns to stacked single storeys. *[catalog]*
- No empty hex: every binnable cell holds a planter, or there is a stated
  reason. Fill gaps the footprint leaves: two touching neighbours take a
  notch planter, three take a bay. *[catalog; owner on the film tables:
  "you're wasting space by not having bins"]*
- **End caps on every open face, staggered, the tallest that fit.**
  Neighbouring faces alternate where their seams fall (brickwork), and within
  that each cap is as tall as it can be (2-storey caps over 1-storey): a
  3-storey face is capped 2+1 or 1+2, a 2-storey face 2 or 1+1. It gives the
  builds a futurist rhythm. Where every open face is one storey (a stepped
  pyramid's bands), single caps are all that fit. *[owner R3: "Always the
  tallest you can and always staggered when you can"]*
- Populate the obvious faces; no wasted perimeter. *[owner on the film
  tables: "The obvious places to put bolt on bins and such aren't
  populated"]*
- No legs that lift a build for no reason, no "foot hexes", no lower shelf
  under a top. *[owner on the film tables: "the legs are too long", "look
  ridiculous", "a table under the table", "Just do normal legs man"]*

### Planting and staging
- Plants go in soil, at rim height: in a drained planter filled with soil, or
  in a real pot that is filled and planted. Never on a lid, never a bare
  plant. *[owner R1: "naked plant cubes"; catalog audit: 88% of plant
  requests went into unsoiled bins]*
- Plant stage matches depth, and plant choice matches position: a herb spiral
  puts dry-loving herbs at the crown and moisture-loving ones at the foot;
  trailing plants low, fruit high. *[owner R2 pick; garden practice]*
- Vary the planting: more than one flower, crops chosen for the build's
  purpose. *[catalog audit: marigold was the only flower]*
- Staging is where a person would put it, and it never hides the unit. No
  props on handles, nothing floating. *[owner R1: battery on the handle;
  owner on the film props: "props are just floating there"; R2: laptop in
  front of the caddy]*
- Foliage must not bury the structure: younger, smaller plants on the outer
  tiers keep the steps of a tiered build readable. *[review round 3]*
- Plant scale matters on screen: very large models (romaine, cabbage, chard
  at harvest) overhang their neighbours and dominate; a pepper without fruit
  does not read as a pepper. *[review round 3]*
- Check the purpose against geometry: a one-cell gap is too small to stand
  in; a sixty-degree wedge does not fit a ninety-degree corner. *[review
  round 3: both builds dropped]*
- A tall single column with a plant on top reads as a bare monolith; height
  should step, so each storey is visible as a change. *[review round 3]*
- Put the tallest part at the back of the expected view so the descent faces
  the viewer. *[review round 3]*
- Props are placed where they rest; a prop is only ever dropped INTO a
  container (a bin or grab bin), never onto a lid or the floor, where it
  tumbles (a lamp lying on the floor, a tilted mug). If it does not rest,
  leave it out. *[review round 4]*
- Deep bins hide what is in them: a tray that should show its parts is a
  shallow one-storey bin on top of a tall column, with that reason stated.
  *[review round 4]*
- A bench needs bench proportions: a seat several cells long, nothing on the
  seat, arms at both ends, mirrored. Three cells reads as a stool or a table.
  *[review round 4]*
- Drawers face the user, on one consistent front (or, for a two-sided piece,
  say so in its purpose). Canted fronts read as
  "use me at an angle", a good primitive for ergonomic desk storage.
  *[owner R1]*

### Parts that hold tools
- Hold each tool by the principle that suits it. *[tool rack review,
  2026-11-26, four reviewers]*
  - Sprung hinged tools (flush cutters, strippers): head up, astride a fin
    their own spring grips; they lift off in one motion.
  - Long needle-nose pliers: a raked slot, about 40 degrees toward the user,
    the jaws inside it. Never hang them by a pivot barely wider than the jaws.
  - Heavy or odd-shaped tools (a crimper): a cradle.
  - Tweezers: a tapered slot they seat in by their arms, the tips relieved;
    never standing on their points.
- Reach: the grip zone of a seated bench is about 100 to 200 mm above the
  bench; the lift out is short and toward the body; the most used tools sit
  in front and low. *[tool rack review]*
- Room for fingers: 25 to 30 mm between grips, or fan the handles sideways;
  leaning them all toward the user adds no room. *[tool rack review; owner:
  "cant them outwards for ergo"]*
- Show each tool broadside where it can be told apart (three needle-nose
  pliers edge-on look the same). *[tool rack review]*
- Nothing hangs over a tray's usable floor. *[tool rack review]*
- Left and right are the user's, facing the part: for a bolt-on whose front
  is +y, the user's right is -x. *[tool rack, tweezers first put on the left]*
- The most used tool goes front and low, and the wall in front of it is
  notched so it comes out with a short lift and a pull. *[tool rack v3: the
  flush cutters, front left]*
- A hung tool sits in a saddle with stops: on a bare fin a tap knocks it off.
  *[tool rack v2 review]*
- A tool with two handle ends stands on both: a step under the higher end.
  On one end it rocks. *[tool rack v2 review]*
- Measure finger room at grip height, not at the seat: pitch the pockets so
  the grips clear (39 mm pitch gave 21 mm, from 6). *[tool rack v3]*
- Trim a holding block to its pockets and their walls; leave the rest of the
  tray as free floor for parts. *[tool rack v3: 876 cm3 from 997, the centre
  left as the parts tray]*
- Order of work: the use and the user's reach first; the base's free space;
  the layout in the part's own frame; the recipe; hex-core's verdict; the
  build; `hex-cad held`; reviewers last. Rulings (may it join the walls, rise
  above the mouth, which tools are in) are asked up front. *[tool rack,
  three rounds]*

## What the owner picked

- **Round 2: tiered-herbs and plant-pyramid.** Height is the organising
  idea, the silhouette reads at a glance and is symmetric, every planting
  surface is used, and the staging is alive (soil, real pots). Drawer, desk
  and device builds were not picked in either round.

## Using this in the agent (proposal)

Which criteria can steer the agent without becoming a rule engine:

- **Plan step** (cheap, model-read): purpose sentence, silhouette, tier plan
  and planting plan written before the first op. The rubric's B section is
  the prompt material.
- **Code checks** (measurable, few): the A constraints the configurator
  does not already enforce: every drawer opens; living plants sit in soil or
  in a filled pot; no empty binnable hex without a stated reason; plant stage
  versus bin depth. Reported in the verdict, fed back before finish.
- **Critique step** (taste): a vision-capable model compares a screenshot
  against section B and the owner-picked examples, and the agent revises once.
  Aesthetic misses are reported, never gated.
