import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, CircleHelp } from "lucide-react";

const STORAGE_KEY = "ertib_order_guide_v1";
let dismissedThisSession = false;
const STEPS = [
  {
    target: "quantity",
    title: "Choose how many",
    text: "Your first item is already in the cart. Use + or − to change its quantity, or the bin to remove it.",
  },
  {
    target: "add",
    title: "Add more food",
    text: "Open Add another item to see the menu. Tap Add for standard options, or Customize to create a different version.",
  },
  {
    target: "customize",
    title: "Make it your way",
    text: "Use Customize to choose the available options for an item. Your choices and updated price appear in the cart.",
  },
  {
    target: "delivery",
    title: "Tell us where to deliver",
    text: "Enter your name, phone number, and delivery block or room. Next time, you can reuse these details or tap Change.",
  },
  {
    target: "review",
    title: "Review, then place your order",
    text: "Tap Review order to check your food, delivery details, and total. Choose cash or online payment, then place your order and follow tracking.",
  },
];

function shouldStartGuide() {
  if (dismissedThisSession) return false;
  try {
    return !localStorage.getItem(STORAGE_KEY) &&
      !localStorage.getItem("ertib_last_order") &&
      !localStorage.getItem("ertib_guest_delivery");
  } catch {
    // Keep the guide available manually if browser storage is unavailable.
    return false;
  }
}

function GuideDialog({ onClose, triggerRef }) {
  const [step, setStep] = useState(0);
  const [layout, setLayout] = useState(null);
  const dialogRef = useRef(null);
  const cardRef = useRef(null);
  const headingRef = useRef(null);
  const arrowId = useId();
  const current = STEPS[step];
  const positioned = Boolean(layout);

  useEffect(() => {
    if (positioned) headingRef.current?.focus({ preventScroll: true });
  }, [step, positioned]);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    const trigger = triggerRef.current;
    const scroll = { left: window.scrollX, top: window.scrollY };
    const overflow = document.body.style.overflow;
    dialog.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      dialog.close();
      document.body.style.overflow = overflow;
      trigger?.focus({ preventScroll: true });
      window.scrollTo({ ...scroll, behavior: "instant" });
    };
  }, [triggerRef]);

  useLayoutEffect(() => {
    const target = document.querySelector(`[data-order-guide="${current.target}"]`) ||
      document.querySelector('[data-order-guide="add"]');
    if (!target) return;
    target.scrollIntoView({ behavior: "instant", block: "center", inline: "nearest" });
    headingRef.current?.focus({ preventScroll: true });

    const position = () => {
      const rect = target.getBoundingClientRect();
      const card = cardRef.current.getBoundingClientRect();
      const width = window.innerWidth;
      const height = window.innerHeight;
      const margin = 16;
      const gap = 38;
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      const clamp = (value, min, max) => Math.max(min, Math.min(value, Math.max(min, max)));
      let left = clamp(centerX - card.width / 2, margin, width - card.width - margin);
      let top;
      let from;
      let to;

      if (rect.bottom + gap + card.height <= height - margin) {
        top = rect.bottom + gap;
        from = { x: clamp(centerX, left + 20, left + card.width - 20), y: top - 4 };
        to = { x: centerX, y: rect.bottom + 8 };
      } else if (rect.top - gap - card.height >= margin) {
        top = rect.top - gap - card.height;
        from = { x: clamp(centerX, left + 20, left + card.width - 20), y: top + card.height + 4 };
        to = { x: centerX, y: rect.top - 8 };
      } else if (rect.right + gap + card.width <= width - margin) {
        left = rect.right + gap;
        top = clamp(centerY - card.height / 2, margin, height - card.height - margin);
        from = { x: left - 4, y: clamp(centerY, top + 20, top + card.height - 20) };
        to = { x: rect.right + 8, y: centerY };
      } else if (rect.left - gap - card.width >= margin) {
        left = rect.left - gap - card.width;
        top = clamp(centerY - card.height / 2, margin, height - card.height - margin);
        from = { x: left + card.width + 4, y: clamp(centerY, top + 20, top + card.height - 20) };
        to = { x: rect.left - 8, y: centerY };
      } else {
        // At large text sizes or very short heights, keep all guide controls reachable.
        top = clamp(rect.top - gap - card.height, margin, height - card.height - margin);
      }
      setLayout({
        target: { left: rect.left - 6, top: rect.top - 6, width: rect.width + 12, height: rect.height + 12 },
        card: { left, top },
        from, to,
      });
    };
    let frame = requestAnimationFrame(position);
    const schedulePosition = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(position);
    };
    const observer = new ResizeObserver(schedulePosition);
    observer.observe(target);
    observer.observe(cardRef.current);
    window.addEventListener("resize", schedulePosition);
    window.addEventListener("scroll", schedulePosition, true);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", schedulePosition);
      window.removeEventListener("scroll", schedulePosition, true);
    };
  }, [current]);

  const keepKeyboardFocus = (event) => {
    if (event.key !== "Tab") return;
    const buttons = [...dialogRef.current.querySelectorAll("button:not(:disabled)")];
    const first = buttons[0];
    const last = buttons[buttons.length - 1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement === headingRef.current)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <dialog ref={dialogRef} className="order-guide-dialog" aria-labelledby="order-guide-title" aria-describedby="order-guide-description" onKeyDown={keepKeyboardFocus} onCancel={(event) => { event.preventDefault(); onClose(); }}>
      {layout && <div className="order-guide-spotlight" style={layout.target} aria-hidden="true" />}
      {layout?.from && (
        <svg className="order-guide-arrow" aria-hidden="true">
          <defs><marker id={arrowId} markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto"><path d="M1,1 L6,4 L1,7" fill="none" stroke="#fbbf24" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></marker></defs>
          <line x1={layout.from.x} y1={layout.from.y} x2={layout.to.x} y2={layout.to.y} stroke="#fbbf24" strokeWidth="3" strokeLinecap="round" markerEnd={`url(#${arrowId})`} />
        </svg>
      )}
      <section ref={cardRef} className="order-guide-card" style={layout?.card || { left: 16, top: 16, visibility: "hidden" }}>
        <div className="order-guide-topline">
          <span>Quick guide · {step + 1} of {STEPS.length}</span>
          <button type="button" onClick={onClose}>Skip guide</button>
        </div>
        <h2 id="order-guide-title" ref={headingRef} tabIndex={-1}>{current.title}</h2>
        <p id="order-guide-description">{current.text}</p>
        <div className="order-guide-actions">
          <button type="button" disabled={step === 0} onClick={() => setStep((value) => value - 1)}><ArrowLeft size={16} /> Back</button>
          <button type="button" className="order-guide-next" onClick={() => step === STEPS.length - 1 ? onClose() : setStep((value) => value + 1)}>
            {step === STEPS.length - 1 ? "Start ordering" : "Next"}<ArrowRight size={16} />
          </button>
        </div>
      </section>
    </dialog>
  );
}

export default function OrderGuide() {
  const [open, setOpen] = useState(shouldStartGuide);
  const triggerRef = useRef(null);
  const close = () => {
    dismissedThisSession = true;
    try { localStorage.setItem(STORAGE_KEY, "seen"); } catch { /* Session dismissal still works. */ }
    setOpen(false);
  };

  // A guide is explanatory only: it never clicks the highlighted controls.
  return (
    <>
      <button ref={triggerRef} type="button" onClick={() => setOpen(true)} className="order-guide-trigger"><CircleHelp size={18} /> Show ordering guide</button>
      {open && <GuideDialog onClose={close} triggerRef={triggerRef} />}
    </>
  );
}
