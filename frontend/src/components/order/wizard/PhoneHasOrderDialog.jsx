import Dialog from "../../Dialog";
import { SUPPORT_CALL } from "../../../utils/support";

/** The number has an open order that was not made on this phone or account. */
export default function PhoneHasOrderDialog({ phone, onChangePhone, onClose }) {
  return (
    <Dialog title="This number already has an order" onClose={onClose}>
      <p>Is {phone} right?</p>
      <button type="button" className="ui-main-button" onClick={onChangePhone}>
        Change phone number
      </button>
      <a className="ui-text-button" href={SUPPORT_CALL}>
        Call us
      </a>
    </Dialog>
  );
}
