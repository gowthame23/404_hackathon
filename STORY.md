# Station 404: the story

**World: Haunted.**

Every link that breaks has to go somewhere. Station 404 is where they end up: a dead transmission on the edge of the web, where missing pages drift in like lost signals. You arrive the way every lost visitor does, through a wrong address, and the page tells you plainly that it doesn't exist (and which address you typed) before anything strange happens.

Then, if you choose, you go through. The 404 becomes a sheet of cloth with something on the other side. Footsteps, interference, distant voices. Hands find the fabric, tear it open, and a hooded, horned thing leans in to look at you. Beyond it are two short nightmares to play: **Ghost Escape**, a run down a haunted road with her always behind you, and **Zombie Shooter**, a dead street where your flashlight is the only light.

**How it was built.** A static site with no build step: HTML, CSS and ES modules. The intro is real-time Three.js (a custom cloth shader, rigged glTF hands, a sculpted creature), both games are procedural 3D, and every sound is synthesised live with the Web Audio API. Vercel serves `404.html` with a real 404 status for every missing path.

**The scare, handled with care.** A warning comes first, with a **Skip the jump scare** option that plays the intro without the attack. Nothing makes a sound until you press Sound. There is no blood and no strobe, Esc or Skip leaves at any moment, and reduced-motion visitors go straight to the games.
