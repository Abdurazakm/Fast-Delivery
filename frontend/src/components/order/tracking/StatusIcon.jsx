import {
  Bike,
  CheckCircle2,
  ChefHat,
  ClipboardCheck,
  PhoneCall,
  Wallet,
  X,
} from "lucide-react";
import { getStatus, mustPayFirst } from "../../../utils/orderStatus";

const ICONS = {
  pending: ClipboardCheck,
  in_progress: ChefHat,
  arrived: Bike,
  delivered: CheckCircle2,
  canceled: X,
  no_show: PhoneCall,
};

export default function StatusIcon({ order }) {
  const Icon = mustPayFirst(order)
    ? Wallet
    : ICONS[getStatus(order)] || ClipboardCheck;
  return <Icon aria-hidden="true" />;
}
