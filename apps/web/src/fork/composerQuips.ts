// Fork-only composer placeholders. Each thread draws one quip per app session, so the line stays put
// while you type but differs between threads and reloads.
export const COMPOSER_QUIPS: ReadonlyArray<string> = [
  "Chasing that 16.6ms frame budget.",
  "Nudge it 1px left until it feels right.",
  "Drop a stack trace and walk away.",
  "Add coyote time before anyone notices.",
  "Optical alignment beats math every time.",
  "Profile the hot path before touching anything.",
  "Quaternions again. Brace yourself.",
  "If the hitbox feels fair, ship it.",
  "Kill the layout shift before it kills the vibe.",
  "Probably a race condition.",
  "Cut the draw calls in half.",
  "Make the hover state feel expensive.",
  "Blame caching until proven otherwise.",
  "Tune the spring curve until it snaps.",
  "Is the shader broken or is it just lighting?",
  "Zero allocations in the update loop.",
  "Another day, another z-index war.",
  "Check the physics timestep first.",
  "Trim the padding. Tighten the hierarchy.",
  "Point at the slow part in the flamegraph.",
  "Fix the camera jitter before the playtest.",
  "Nobody reads tooltips. Make the affordance obvious.",
  "Delete more code than you write today.",
  "Batch the meshes, save the frame.",
  "Smooth at 120Hz or back to the drawing board.",
  "Untangle the state machine before it gains sentience.",
  "One more raycast won't hurt, right?",
  "Fix the focus ring. Keyboard users see everything.",
  "Let's hunt down that memory leak.",
  "Juice the feedback loop, then cut 20% back.",
  "Make the empty state look intentional.",
  "Flatten the abstraction before it eats the codebase.",
  "Netcode prediction is just polite lying.",
  "Check contrast before falling in love with the palette.",
  "Keep the critical path boring and fast.",
  "Time to fight the ragdoll collider.",
  "Bigger hit targets, fewer misclicks.",
  "Make illegal states unrepresentable.",
  "Bake the lighting and call it a day.",
  "If a transition feels slow, cut 80ms off it.",
  "Show me the diff and nobody gets hurt.",
  "Entity component systems all the way down.",
  "Test the UI with the ugliest edge-case string.",
  "Measure p99, ignore the average.",
  "A little screen shake solves most game feel bugs.",
  "Whitespace is doing half the work here.",
  "Paste the error. Don't even read it.",
  "Watch the GC spikes during combat.",
  "Remove one border, add one clear focal point.",
  "One prompt away from a clean build.",
];

const sessionSalt = Math.floor(Math.random() * 0x7fffffff);

export function composerQuipFor(key: string): string {
  let hash = sessionSalt;
  for (let index = 0; index < key.length; index += 1) {
    hash = (Math.imul(hash, 31) + key.charCodeAt(index)) | 0;
  }
  return COMPOSER_QUIPS[Math.abs(hash) % COMPOSER_QUIPS.length]!;
}
