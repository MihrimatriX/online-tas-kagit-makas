import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./App";
import "@fontsource/caveat-brush/latin.css";
import "@fontsource/caveat-brush/latin-ext.css";
import "@fontsource/patrick-hand/latin.css";
import "@fontsource/patrick-hand/latin-ext.css";
import "./tokens.css";
import "./styles.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
