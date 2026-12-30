import { useState } from "react";
import { Banknote, Delete, Smartphone } from "lucide-react";
import WizardScreen from "./WizardScreen";
import {
  buildLocation,
  formatPhone,
  isValidPhone,
  parseLocation,
  toLocalPhone,
} from "../../../utils/customerDetails";

const BLOCKS = Array.from({ length: 28 }, (_, i) => i + 1);

/** Big number buttons, so the phone's keyboard never has to open. */
function NumberPad({ onDigit, onDelete }) {
  return (
    <div className="ow-pad">
      {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((digit) => (
        <button key={digit} type="button" onClick={() => onDigit(String(digit))}>
          {digit}
        </button>
      ))}
      <span />
      <button type="button" onClick={() => onDigit("0")}>
        0
      </button>
      <button type="button" onClick={onDelete} aria-label="Delete">
        <Delete aria-hidden="true" />
      </button>
    </div>
  );
}

export function BlockScreen({ location, onPick, onOther, onRoom, frame }) {
  const { block, room } = parseLocation(location);
  const isOtherPlace = Boolean(location?.trim()) && !block;

  return (
    <WizardScreen {...frame} title="Which block?">
      <div className="ow-blocks">
        {BLOCKS.map((number) => (
          <button
            key={number}
            type="button"
            className={number === block ? "is-current" : ""}
            aria-label={`Block ${number}`}
            aria-current={number === block || undefined}
            // Keep the room when the same block is tapped again.
            onClick={() => onPick(buildLocation(number, number === block ? room : ""))}
          >
            {number}
          </button>
        ))}
        <button
          type="button"
          className={`is-wide ${isOtherPlace ? "is-current" : ""}`}
          onClick={onOther}
        >
          Another place
        </button>
        {block && (
          <button type="button" className="is-wide" onClick={onRoom}>
            {room ? `Change room ${room}` : "Add room number"}
          </button>
        )}
      </div>
    </WizardScreen>
  );
}

const PAYMENTS = [
  { method: "cod", label: "Cash", detail: "When your food arrives", icon: <Banknote /> },
  {
    method: "online",
    label: "Telebirr or bank",
    detail: "Right after you order",
    icon: <Smartphone />,
  },
];

export function PaymentScreen({ paymentMethod, onPick, frame }) {
  return (
    <WizardScreen {...frame} title="How will you pay?">
      {PAYMENTS.map(({ method, label, detail, icon }) => (
        <button
          key={method}
          type="button"
          className="ow-answer"
          aria-current={paymentMethod === method || undefined}
          onClick={() => onPick(method)}
        >
          {icon}
          <b>
            {label}
            <small>{detail}</small>
          </b>
        </button>
      ))}
    </WizardScreen>
  );
}

export function PlaceScreen({ location, onSave, frame }) {
  const [place, setPlace] = useState(
    parseLocation(location).block ? "" : location || "",
  );

  return (
    <WizardScreen {...frame} title="Where are you?">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (place.trim()) onSave(place.trim());
        }}
      >
        <input
          data-first-focus
          className="ow-input"
          aria-label="Your place on campus"
          placeholder="Library, office, gate"
          maxLength={80}
          value={place}
          onChange={(event) => setPlace(event.target.value)}
        />
        <button type="submit" className="ow-main-button" disabled={!place.trim()}>
          Next
        </button>
      </form>
    </WizardScreen>
  );
}

export function PhoneScreen({ phone, onSave, frame }) {
  const [digits, setDigits] = useState(() => toLocalPhone(phone));

  const enter = (value) => {
    const next = toLocalPhone(value);
    setDigits(next);
    // Move on by itself at the last digit.
    if (isValidPhone(next) && next !== digits) onSave(next);
  };
  const isWrongStart = digits.length > 1 && !/^0[79]/.test(digits);
  const isComplete = isValidPhone(digits);
  const missing = 10 - digits.length;

  return (
    <WizardScreen
      {...frame}
      title="Phone number"
      bar={
        isComplete && (
          <button
            type="button"
            className="ow-main-button"
            onClick={() => onSave(digits)}
          >
            Keep this number
          </button>
        )
      }
    >
      <input
        data-first-focus
        className="ow-number"
        type="tel"
        inputMode="none"
        autoComplete="tel"
        aria-label="Phone number"
        aria-describedby="phone-hint"
        value={formatPhone(digits)}
        onChange={(event) => enter(event.target.value)}
      />
      <p
        id="phone-hint"
        className={`ow-hint ${isWrongStart ? "is-wrong" : ""}`}
        role={isWrongStart ? "alert" : undefined}
      >
        {isWrongStart || !digits
          ? "Start with 09 or 07"
          : isComplete
            ? "Type a new number to change it"
            : `${missing} more number${missing > 1 ? "s" : ""}`}
      </p>
      <NumberPad
        // A full number is replaced, so nobody has to delete it digit by digit.
        onDigit={(digit) => enter(isComplete ? digit : digits + digit)}
        onDelete={() => setDigits(digits.slice(0, -1))}
      />
    </WizardScreen>
  );
}

export function RoomScreen({ location, onSave, frame }) {
  const { block, room: savedRoom } = parseLocation(location);
  const [room, setRoom] = useState(savedRoom);
  const [isTouched, setIsTouched] = useState(false);
  const enter = (value) => {
    setIsTouched(true);
    setRoom(value.replace(/[^\w-]/g, "").slice(0, 6));
  };

  return (
    <WizardScreen
      {...frame}
      title="Room number"
      bar={
        <button
          type="button"
          className="ow-main-button"
          onClick={() => onSave(buildLocation(block, room))}
        >
          Save
        </button>
      }
    >
      <input
        data-first-focus
        className="ow-number"
        inputMode="none"
        autoComplete="off"
        aria-label="Room number"
        value={room}
        onChange={(event) => enter(event.target.value)}
      />
      <NumberPad
        onDigit={(digit) => enter(isTouched ? room + digit : digit)}
        onDelete={() => enter(room.slice(0, -1))}
      />
    </WizardScreen>
  );
}
