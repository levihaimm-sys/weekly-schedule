// Multi-select shared values. Kept out of the "use client" bar component: a
// server component that imports a plain value from a client module gets a
// client reference instead of the string.

export const BULK_FORM = "kids-bulk";
export const TASKS_BULK_FORM = "tasks-bulk";

// The row checkbox: big and clearly marked when on.
export const checkboxClass = "mt-0.5 size-5 shrink-0 cursor-pointer accent-emerald-600";
