import { createRoot } from "react-dom/client";
import { startAutoUpdate } from "@/lib/autoUpdate";
import App from "./App.tsx";
import "./font.css";
import "./index.css";

// Keep every device on the newest version by itself (see autoUpdate.ts).
startAutoUpdate();

createRoot(document.getElementById("root")!).render(<App />);
