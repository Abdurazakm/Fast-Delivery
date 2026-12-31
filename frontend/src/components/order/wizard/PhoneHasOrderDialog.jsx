import WizardDialog from "./WizardDialog";

/** The number has an open order that was not made on this phone or account. */
export default function PhoneHasOrderDialog({ phone, onChangePhone, onClose }) {
  return (
    <WizardDialog title="This number already has an order" onClose={onClose}>
      <p>
        Is {phone} right? If it is your order, open it on the phone or account
        you ordered with, or call us.
      </p>
      <button type="button" className="ow-main-button" onClick={onChangePhone}>
        Change phone number
      </button>
      <a className="ow-second-button" href="tel:+251954724664">
        Call us
      </a>
    </WizardDialog>
  );
}
