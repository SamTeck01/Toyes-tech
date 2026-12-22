import type { OrderStatus } from "@/context/OrderContext";

export const STAGES: { status: OrderStatus; label: string; body: string }[] = [
  { status: "packing", label: "Packing", body: "We're checking and packing your order." },
  { status: "transporting", label: "On the way", body: "It's with the courier." },
  { status: "reached", label: "Arrived near you", body: "It's at your local centre." },
  { status: "completed", label: "Delivered", body: "You have it." },
];
