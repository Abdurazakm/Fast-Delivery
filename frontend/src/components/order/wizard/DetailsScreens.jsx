import { useLayoutEffect, useRef, useState } from "react";
import WizardScreen from "./WizardScreen";
import {
  formatPhone,
  getBlock,
  isValidPhone,
  toLocalPhone,
} from "../../../utils/customerDetails";
import { DEFAULT_CUSTOMER_NAME } from "../../../utils/orderItems";

const BLOCKS = Array.from({ length: 28 }, (_, i) => i + 1);

export function BlockScreen({ location, onPick, onOther, frame }) {
  const block = getBlock(location);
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
            onClick={() => onPick(`Block ${number}`)}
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
      </div>
    </WizardScreen>
  );
}

export function PlaceScreen({ location, onSave, isStaff, frame }) {
  const [place, setPlace] = useState(getBlock(location) ? "" : location || "");

  return (
    <WizardScreen {...frame} title={isStaff ? "Which place?" : "Where are you?"}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (place.trim()) onSave(place.trim());
        }}
      >
        <input
          data-first-focus
          className="ui-input"
          aria-label={isStaff ? "Place on campus" : "Your place on campus"}
          placeholder="Library, office, gate"
          maxLength={80}
          value={place}
          onChange={(event) => setPlace(event.target.value)}
        />
        <button type="submit" className="ui-main-button" disabled={!place.trim()}>
          Next
        </button>
      </form>
    </WizardScreen>
  );
}

/**
 * Uses the phone's own keyboard, which can suggest the customer's number. The
 * button is right under the number, because the keyboard covers the bottom.
 */
export function PhoneScreen({ phone, onSave, isStaff, frame }) {
  const [digits, setDigits] = useState(() => toLocalPhone(phone));
  const input = useRef(null);
  const cursor = useRef(null);

  // Adding the spaces would move the cursor away from a digit in the middle.
  useLayoutEffect(() => {
    if (cursor.current === null) return;
    input.current.setSelectionRange(cursor.current, cursor.current);
    cursor.current = null;
  }, [digits]);

  const enter = ({ value, selectionStart }) => {
    const next = toLocalPhone(value);
    const before = toLocalPhone(value.slice(0, selectionStart)).length;
    cursor.current = formatPhone(next.slice(0, before)).length;
    setDigits(next);
    // Move on by itself at the last digit.
    if (isValidPhone(next) && next !== digits) onSave(next);
  };
  const isWrongStart = digits.length > 1 && !/^0[79]/.test(digits);
  const isComplete = isValidPhone(digits);
  const missing = 10 - digits.length;

  return (
    <WizardScreen {...frame} title={isStaff ? "Customer's phone" : "Phone number"}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (isComplete) onSave(digits);
        }}
      >
        <input
          ref={input}
          data-first-focus
          className="ow-number"
          type="tel"
          name="phone"
          // Staff would only be offered their own number.
          autoComplete={isStaff ? "off" : "tel"}
          aria-label="Phone number"
          aria-describedby="phone-hint"
          placeholder={isStaff ? "Their number" : "Your number"}
          value={formatPhone(digits)}
          onChange={(event) => enter(event.target)}
          // Typing replaces a saved number, so nobody has to delete it first.
          onFocus={(event) => event.target.select()}
        />
        <p
          id="phone-hint"
          className={`ow-hint ${isWrongStart ? "is-wrong" : ""}`}
          role={isWrongStart ? "alert" : undefined}
        >
          {isWrongStart || !digits
            ? "Start with 09 or 07"
            : isComplete
              ? ""
              : `${missing} more number${missing > 1 ? "s" : ""}`}
        </p>
        <button type="submit" className="ui-main-button" disabled={!isComplete}>
          {isComplete ? "Keep this number" : "Next"}
        </button>
      </form>
    </WizardScreen>
  );
}

/** Only staff see this. An order without a name gets the usual one. */
export function NameScreen({ name, onSave, frame }) {
  const [text, setText] = useState(name === DEFAULT_CUSTOMER_NAME ? "" : name || "");

  return (
    <WizardScreen {...frame} title="Customer's name">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onSave(text.trim());
        }}
      >
        <input
          data-first-focus
          className="ui-input"
          aria-label="Customer's name"
          autoComplete="off"
          placeholder={DEFAULT_CUSTOMER_NAME}
          maxLength={80}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <button type="submit" className="ui-main-button">
          Save
        </button>
      </form>
    </WizardScreen>
  );
}
