// The upstream merge library is checked separately with its original nullability rules.
type Part = { name: string; bytes: Uint8Array };
type Request = { before: Part[]; after: Part[]; styles: "own" | "template" };
export function joinDocx(
  out: Uint8Array,
  request: Request,
): Promise<Uint8Array>;
