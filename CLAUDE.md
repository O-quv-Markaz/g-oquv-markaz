# Project notes for Claude

- Brand name only through the editable center profile (`getCenterProfile()` / `useBrand()`), never hard-coded.
- Anything not requested stays a "Coming soon" card (`ComingSoon`), EN/UZ/RU texts (Uzbek Latin with `ʻ`), light/dark, responsive.
- Authorize in every server action / route / loader (`can()` in `src/lib/permissions.ts`); validate with Zod; audit sensitive changes.
- Never force push; never print or hard-code passwords, tokens or codes.

## React rules (focus bug, Step C1)
- **Never define a component inside another component** (also not wrappers like `const Row = () => ...` used as `<Row />`). Each render creates a new component type, React remounts the subtree and inputs lose focus after every character. Hoist it to module level and pass data as props, or call a plain render function. ESLint enforces this (`react/no-unstable-nested-components`).
- Effects that move focus (`.focus()`) must not depend on inline callbacks (e.g. `onClose`): keep callbacks in a ref (see `Modal`).
- Do not put unstable `key` props on form wrappers.
