# Station 404: the story

**World: Haunted. The place: The Other Side of the Page.**

Every page on the web is printed on a thin sheet. When a page goes missing, its sheet is still hanging there, blank except for 404, and it is thinner than it looks. Station 404 is the stop where lost pages end up: behind the sheet.

You arrive the way every lost visitor does, through a wrong address, and the page first tells you plainly that it doesn't exist, which address you typed, and how to get home. Then, if you choose, you look closer. The 404 becomes cloth. Something moves behind it: static, footsteps, distant voices. Hands grip the fabric and tear it open, and a hooded, horned thing leans through to look at you. Behind it are the places lost things go: a road where she follows you (**Ghost Escape**) and a street that never empties (**Zombie Shooter**).

**How it was built.** A static site with no build step: HTML, CSS and ES modules. The intro is real-time Three.js, with a custom cloth shader, skinned glTF hands and a sculpted creature. Both games are procedural 3D, and every sound is synthesised live with the Web Audio API. Vercel serves `404.html` with a real 404 status for every missing path.

**The scare, handled with care.** A warning comes first, with a **Skip the jump scare** option that plays the intro without the attack. Nothing makes a sound until you press Sound. There is no blood and no strobe, Esc or Skip leaves at any moment, and reduced-motion visitors go straight to the games.
