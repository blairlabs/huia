import { queryOptions } from "@tanstack/react-query";
import { Result } from "effect";
import { z } from "zod";
import { parseJson } from "@/shared/json";

const STORAGE_KEY = "huia:unconfirmed-check-ins";

/** A Check-in the server hasn't answered: IDs only, never a name, email or QR code. */
const unconfirmedCheckInSchema = z.object({
  userId: z.string(),
  eventId: z.string(),
  sessionId: z.string(),
  ticketId: z.string(),
});

type UnconfirmedCheckIn = z.infer<typeof unconfirmedCheckInSchema>;

/** The Ticket and session a Check-in is for, which identify it. */
export type TicketSession = Pick<UnconfirmedCheckIn, "ticketId" | "sessionId">;

/** Whether two Check-ins are for the same Ticket and session. */
export function isSameCheckIn(a: TicketSession, b: TicketSession): boolean {
  return a.ticketId === b.ticketId && a.sessionId === b.sessionId;
}

function readNote(): UnconfirmedCheckIn[] {
  const stored = Result.getOrNull(Result.try(() => sessionStorage.getItem(STORAGE_KEY)));
  const note = Result.getOrNull(parseJson(stored ?? "[]"));

  return z.array(unconfirmedCheckInSchema).safeParse(note).data ?? [];
}

function writeNote(checkIns: UnconfirmedCheckIn[]): void {
  try {
    if (checkIns.length === 0) sessionStorage.removeItem(STORAGE_KEY);
    else sessionStorage.setItem(STORAGE_KEY, JSON.stringify(checkIns));
    // oxlint-disable-next-line eslint/no-empty -- storage can be blocked or full, and the waiting message already says to keep Huia open
  } catch {}
}

/** The Check-ins `userId` made in this tab that an earlier page load never got an answer to. It reads the tab's note once per page load, so it leaves out those this page is waiting on, and deletes anybody else's. */
export function unconfirmedCheckInsQuery(userId: string, eventId: string) {
  return queryOptions({
    queryKey: ["unconfirmed-check-ins", userId, eventId],
    queryFn: () => {
      const own = readNote().filter((checkIn) => checkIn.userId === userId);
      writeNote(own);

      return own.filter(
        (checkIn, index) =>
          checkIn.eventId === eventId &&
          own.findIndex((other) => isSameCheckIn(other, checkIn)) === index,
      );
    },
    staleTime: "static",
    gcTime: Infinity,
  });
}

/** Notes a Check-in in this tab until `call` is answered, either way. One that names no user, session or Ticket isn't noted. */
export async function noteUntilAnswered<A>(
  checkIn: Partial<UnconfirmedCheckIn>,
  call: () => Promise<A>,
): Promise<A> {
  const noted = unconfirmedCheckInSchema.safeParse(checkIn).data;

  if (!noted) return await call();

  writeNote([...readNote(), noted]);

  try {
    return await call();
  } finally {
    const note = readNote();
    const index = note.findIndex((other) => isSameCheckIn(other, noted));

    writeNote(note.filter((_, position) => position !== index));
  }
}

/** Forgets Check-ins that turned out to be recorded, or that the person dismissed. */
export function forgetCheckIns(settled: readonly TicketSession[]): void {
  writeNote(readNote().filter((checkIn) => !settled.some((one) => isSameCheckIn(one, checkIn))));
}

/** Forgets every noted Check-in, for signing out. */
export function forgetAllCheckIns(): void {
  writeNote([]);
}
