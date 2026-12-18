import React, { useState, useRef } from "react";
import { render, Box, Text, useInput } from "ink";
import TextInput from "ink-text-input";
import Spinner from "ink-spinner";
import path from "node:path";
import { getActiveMentionQuery, listMathcingEntries } from "./mentionAutocomplete.js";
import { getCurrentProjectPath } from "./file-executer.js";
import { PROJECT_ROOT } from "../config.js";
import { buildMessageWithFileContext } from "./extractFiles.js";
import { getBlueprintPrompt, SYSTEM_INSTRUCTION } from "../ai/prompts.js";
import { runMyAgent } from "./ai.js";

const e = React.createElement;

function App() {
  const [messages] = useState([{ role: "system", content: SYSTEM_INSTRUCTION }]);
  const [history, setHistory] = useState([
    { role: "system", text: "Ready. Type @ to reference a file." },
  ]);
  const [input, setInput] = useState("");
  const [suggestions, setSuggestions] = useState([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [isThinking, setIsThinking] = useState(false);
  const isFirstTurn = useRef(true);
  const requestId = useRef(0);

  // Arrow-key navigation through the dropdown, while it's open.
  useInput((inputChar, key) => {
    if (suggestions.length === 0) return;
    if (key.downArrow) {
      setSelectedIndex((i) => Math.min(i + 1, suggestions.length - 1));
    } else if (key.upArrow) {
      setSelectedIndex((i) => Math.max(i - 1, 0));
    } else if (key.tab) {
      applySuggestion(suggestions[selectedIndex]);
    }
  });

  function applySuggestion(picked) {
    // Replace the partial @mention at the end of the input with the full picked path.
    const newInput = input.replace(/@(\S*)$/, `@${picked}`);
    setInput(newInput);
    setSuggestions([]);
    setSelectedIndex(0);
  }

  function handleChange(value) {
    setInput(value);
    const query = getActiveMentionQuery(value);

    if (query === null) {
      setSuggestions([]);
      return;
    }

    const projectDir = getCurrentProjectPath() || PROJECT_ROOT;
    const thisRequest = ++requestId.current;
    listMathcingEntries(query, projectDir).then((matches) => {
      if (thisRequest === requestId.current) {
        setSuggestions(matches);
        setSelectedIndex(0);
      }
    });
  }

  async function handleSubmit(value) {
    const userText = value.trim();
    setInput("");
    setSuggestions([]);
    if (!userText) return;

    setHistory((prev) => [...prev, { role: "user", text: userText }]);

    const onLog = (entry) => {
      setHistory((prev) => [...prev, entry]);
    };

    const extractedContent = await buildMessageWithFileContext(userText);
    const content = isFirstTurn.current ? getBlueprintPrompt(extractedContent) : extractedContent;
    isFirstTurn.current = false;
    messages.push({ role: "user", content });

    setIsThinking(true);
    const answer = await runMyAgent(messages, onLog);
    setIsThinking(false);

    setHistory((prev) => [...prev, { role: "agent", text: answer }]);
  }

  const colorFor = { user: "blue", agent: "magenta", system: "gray", tool: "green", error: "red" };

  return e(
    Box,
    { flexDirection: "column", height: "100%" },
    e(
      Box,
      { flexDirection: "column", flexGrow: 1 },
      ...history.map((msg, i) =>
        e(Text, { key: i, color: colorFor[msg.role] || "white" }, `${msg.role}: ${msg.text}`)
      ),
      isThinking ? e(Text, { color: "yellow" }, e(Spinner, { type: "dots" }), " Thinking...") : null
    ),
    suggestions.length > 0
      ? e(
          Box,
          { flexDirection: "column", marginLeft: 2, marginBottom: 1 },
          ...suggestions.slice(0, 8).map((s, i) =>
            e(
              Text,
              { key: i, color: i === selectedIndex ? "black" : "gray", backgroundColor: i === selectedIndex ? "cyan" : undefined },
              s
            )
          ),
          e(Text, { color: "gray", dimColor: true }, "(↑/↓ to navigate, Tab to select)")
        )
      : null,
    e(
      Box,
      { borderStyle: "round", borderColor: "blue", paddingX: 1 },
      e(Text, { color: "blue", bold: true }, "> "),
      e(TextInput, { value: input, onChange: handleChange, onSubmit: handleSubmit })
    )
  );
}

render(e(App));