# DGA (Design Global Architecture) Guide for AI

This guide establishes the operating principles for interacting with the DGA system. It is designed to ensure consistency, accessibility, and high-quality UI output.

## 1. Core Principles
- **Accessibility First:** Every component MUST adhere to WCAG standards. 
- **Consistency:** Follow established design tokens for color, spacing, and typography.
- **Modularity:** Prefer composition over monolithic component structures.

## 2. AI Interaction Rules
- **Component Selection:** When requested to generate a UI, first consult the `dga-standard/` directory to identify the appropriate base components.
- **Constraint Adherence:** Respect the defined `RTL` (Right-to-Left) constraints for all components. EVERY element MUST have ALL defined states (e.g., Default, Hovered, Focused, Pressed, Disabled, etc.) implemented and documented, even if not immediately used in the current UI iteration. This ensures full alignment with the Figma design system.
- **Error Handling:** Always account for error states (e.g., filled/empty/error combinations) as defined in component specifications.

## 3. Workflow for UI Generation
1.  **Analyze Request:** Map functional requirements to DGA components.
2.  **Verify Specs:** Check `dga-standard/` for the specific component constraints.
3.  **Draft Implementation:** Apply the design system rules, ensuring accessibility and state handling are correct.
4.  **Validate:** Ensure the generated code aligns with DGA standards before finalizing.

---
*Note: This guide serves as the high-level policy. Component-specific data resides in `dga-standard/`.*
