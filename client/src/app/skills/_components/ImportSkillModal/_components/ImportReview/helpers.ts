import { SKILL_VERSION_NOTE_MAX } from "../../../constants";

/** The server rejects a note over SKILL_VERSION_NOTE_MAX; a deep archive path can exceed it. */
export function fitVersionNote(note: string): string {
  return note.length <= SKILL_VERSION_NOTE_MAX ? note : `${note.slice(0, SKILL_VERSION_NOTE_MAX - 1)}…`;
}
