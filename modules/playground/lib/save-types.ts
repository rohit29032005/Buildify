export type SaveFailureCode = "UNAUTHORIZED" | "NOT_FOUND" | "INVALID_INPUT" | "CONFLICT" | "UNAVAILABLE";
export type SaveResult =
  | { success: true; revision: string }
  | { success: false; code: SaveFailureCode; message: string };
export type SaveStatus = "saved" | "unsaved" | "saving" | "error" | "conflict";
