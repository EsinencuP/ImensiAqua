"use client";

import type { RoomView } from "@/lib/contracts";
import type { Messages } from "@/lib/i18n";

const MAX_SEGMENTS = 3;

type Props = { rooms: RoomView[]; selected: RoomView; disabled: boolean; t: Messages; onChoose: (id: string) => void };

/** A plain title for one room, a segmented control for a few, a native list for many. */
export function RoomPicker({ rooms, selected, disabled, t, onChoose }: Props) {
  if (rooms.length === 1) return <h1 className="text-3xl font-bold">{t.room} {selected.number}</h1>;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <h1 className="text-3xl font-bold">{t.room}</h1>
      {rooms.length <= MAX_SEGMENTS ? (
        <fieldset disabled={disabled} className="flex rounded-full border border-line p-0.5">
          <legend className="sr-only">{t.chooseRoom}</legend>
          {rooms.map((room) => (
            <label key={room.id} className="grid min-h-11 min-w-16 cursor-pointer place-items-center rounded-full px-4 text-lg font-semibold has-checked:bg-action has-checked:text-on-action has-focus-visible:outline-3 has-focus-visible:outline-(--outline)">
              <input type="radio" name="room" className="sr-only" checked={room.id === selected.id} onChange={() => onChoose(room.id)} />
              {room.number}
            </label>
          ))}
        </fieldset>
      ) : (
        <select
          aria-label={t.chooseRoom}
          value={selected.id}
          disabled={disabled}
          className="min-h-12 rounded-full border border-line bg-bg px-4 text-lg font-semibold"
          onChange={(event) => onChoose(event.target.value)}
        >
          {rooms.map((room) => <option key={room.id} value={room.id}>{room.number}</option>)}
        </select>
      )}
    </div>
  );
}
