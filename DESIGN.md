# FlowFX Studio Design Direction

Reading this as: dockable DaVinci Resolve plugin workbench for video editors, in a dark studio instrument style, dial ENERGY 2 / RHYTHM 2 / MOTION 2.

## Visual Identity and Palette

Dark studio neutral ground matches DaVinci Resolve's Edit and Fusion panels so the docked workbench sits naturally next to color-critical footage without casting glare. One deliberate amber accent marks active selection and primary timeline actions; semantic teal, green, and coral appear only for real timing, connection, or error states.

```css
:root {
  --bg-canvas: #111318;
  --bg-panel: #181b22;
  --bg-surface: #20242d;
  --bg-surface-2: #2a2f3a;
  --border: #373e4c;
  --border-control: #75839c;
  --text-primary: #f1f4f9;
  --text-secondary: #a5b0c4;
  --text-muted: #98a3b8;
  --accent: #f59e0b;
  --accent-hover: #fbbf24;
  --accent-ink: #111318;
  --teal: #14b8a6;
  --green: #22c55e;
  --danger: #f87171;
  --font-sans: "Plus Jakarta Sans", "Segoe UI", system-ui, -apple-system, sans-serif;
  --font-mono: "JetBrains Mono", Consolas, ui-monospace, monospace;
}
```

### Verified WCAG 2.x Contrast Ratios

| Pairing | Ratio | Result |
|---------|-------|--------|
| `#f1f4f9` on `#181b22` | 15.63:1 | Pass AA / AAA |
| `#f1f4f9` on `#20242d` | 14.09:1 | Pass AA / AAA |
| `#a5b0c4` on `#20242d` | 7.11:1 | Pass AA / AAA |
| `#a5b0c4` on `#2a2f3a` | 6.13:1 | Pass AA |
| `#98a3b8` on `#20242d` | 6.12:1 | Pass AA |
| `#98a3b8` on `#2a2f3a` | 5.28:1 | Pass AA |
| `#111318` on `#f59e0b` | 8.65:1 | Pass AA / AAA |
| `#14b8a6` on `#20242d` | 6.24:1 | Pass AA |
| `#22c55e` on `#181b22` | 7.56:1 | Pass AA / AAA |
| `#f87171` on `#20242d` | 5.62:1 | Pass AA |
| `#75839c` on `#2a2f3a` (control borders) | 3.50:1 | Pass Non-Text 3:1 |

## Typography

- `Plus Jakarta Sans` (system fallback `Segoe UI`, sans-serif) for controls, preset titles, and cue text: high legibility at 12px to 16px inside narrow Resolve dock columns.
- `JetBrains Mono` strictly for timecodes (`00:01:14:08`), durations (`0.45s`), frame rates, and `.setting` paths so numbers align cleanly in columns without decorative terminal styling.

## Layout and Component Rules

- **Start inside the task:** The `Caption` tab opens directly on the live Caption Preview Stage (`16:9` / `9:16` toggle) paired immediately above the 3 visual style buttons (`Pop Highlight`, `Karaoke`, `Minimal Clean`) so every style click changes the preview in view.
- **Visual choices show real differences:** Each caption preset button renders a typographic specimen of its real treatment; each Motion Graphics card renders the actual geometry (lower-third bar, pill tag, badge, progress bar, or split headline).
- **Hairline structure over nested boxes:** Separate logical sections with `1px solid var(--border)` hairlines and deliberate spacing rather than cards nested inside cards.
- **Honest environment and job states:** Every status indicator maps to live API probe output. Empty, loading/running, and error states state the cause and next action plainly.
- **Responsive breakpoints:** Reflow cleanly across narrow Resolve docks (`360px`), standard panel width (`480px`), and wider desktop browser viewports (`>= 960px`, two-column workbench layout for `Caption` preview + controls), with `44px` minimum tap targets and zero horizontal overflow.
- **Motion discipline (MOTION 2):** Hover/selected preset previews and the explicit Play/Pause caption stage preview demonstrate real Fusion animation behavior. All continuous preview motion stops under `prefers-reduced-motion: reduce`.

## Decision Reasons (R-31)

- **Why dark neutral + single amber accent:** Prevents eye strain and color cast beside Resolve video viewers while keeping active selection unmistakable.
- **Why hairline dividers instead of nested cards:** Maximizes readable width inside a 360px to 480px Resolve Workflow Integration dock.
- **Why JetBrains Mono only on telemetry/timecodes:** Tabular rhythm speeds up scanning cue start/end timestamps and clip durations.
- **Why live stage above style buttons:** Editors judge subtitle legibility and safe-zone framing visually before exporting `.setting` macros.
- **Why Play/Pause toggle on caption stage:** Gives editors control over motion previews longer than 5 seconds and honors `prefers-reduced-motion`.
