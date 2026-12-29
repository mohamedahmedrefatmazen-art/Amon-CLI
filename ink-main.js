import React, { useState, useRef, useMemo, useEffect } from "react";
import { setApprovalHandler } from "./services/approvalGate.js";
import { render, Box, Text, useApp, useInput, Static } from "ink";
import TextInput from "ink-text-input";
import Spinner from "ink-spinner";
import { getActiveMentionQuery, listMathcingEntries } from "./services/mentionAutocomplete.js";
import { PROJECT_ROOT } from "./config.js";
import { buildMessageWithFileContext } from "./services/extractFiles.js";
import { getCurrentProjectPath, saveSession } from "./services/file-executer.js";
import { handleClearCommand } from "./services/clearToken.js";
import { getAvailableModels, resolveSavedModel, modelLabel, modelPickerEmptyMessage } from "./services/modelSelector.js";
import { setConfig, getConfig, deleteConfig } from "./services/config-service.js";
import { getStats } from "./services/usageTracker.js";
import { clearHistory } from "./services/clearHistory.js";
import * as ai from "./services/ai.js";
import { setForcedModel, getLastModel } from "./services/aiClient.js";
import { AmonKernel } from "./kernel/engine.js";

const e = React.createElement;

export function canSubmit(isThinking, pendingAction) {
  return !isThinking && !pendingAction;
}

export function isExitCommand(text) {
  return /^(exit|quit)$/i.test(text.trim());
}

export async function runTurn(kernel, text, signal, onText) {
  const content = await buildMessageWithFileContext(text);
  return kernel.run(content, { signal, ...(onText ? { onText } : {}) });
}

// Reuse the model chosen with /model in an earlier session if it still exists;
// otherwise forget it so the status line never shows a model Amon is not using.
export function restoreSavedModel() {
  const { model, notice } = resolveSavedModel(getConfig().selectedModel, getAvailableModels());
  if (model) setForcedModel(model.provider, model.name);
  else if (notice) deleteConfig('selectedModel');
  return { selected: model?.id ?? null, notice };
}

function App({ initialMessages, startupModel = { selected: null, notice: null } }) {
  const { exit } = useApp();
  const [messages] = useState(initialMessages);
  // Instantiate the kernel
  const kernel = useMemo(() => {
      const k = new AmonKernel();
      k.messages = initialMessages;
      return k;
  }, [initialMessages]);

  const [finalizedHistory, setFinalizedHistory] = useState([
    { role: "Amon", text: `I'm Amon, your coding agent. Type @ to reference a file, or just tell me what you'd like to build, also note during working on this project you can save your work and load it again.` },
    { role: "Amon", text: `please note your API's will be deleted Automatically every 30 days for your securities.` },
    { role: "Amon", text: `Press Esc to stop me, or type 'exit' to quit.` },
    ...(startupModel.notice ? [{ role: "Amon", text: startupModel.notice }] : []),
  ]);
  const [input, setInput] = useState("");
  const [suggestions, setSuggestions] = useState([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [isThinking, setIsThinking] = useState(false);
  const [streamText, setStreamText] = useState("");
  const [isModelSelectorOpen, setIsModelSelectorOpen] = useState(false);
  const [availableModels, setAvailableModels] = useState(getAvailableModels());
  const [selectedModel, setSelectedModel] = useState(startupModel.selected);
  const [lastModel, setLastModel] = useState(null);
  const requestId = useRef(0);
  const [commandHistory, setCommandHistory] = useState([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [pendingAction, setPendingAction] = useState(null);
  const [acceptSelected, setAcceptSelected] = useState(false);
  // Block repeat submissions immediately, before React commits the next render.
  const running = useRef(false);
  const approval = useRef(null);
  const acceptSelectedRef = useRef(false);
  function selectApproval(accept) {
    // Enter can arrive before React renders the arrow key selection.
    acceptSelectedRef.current = accept;
    setAcceptSelected(accept);
  }
  useEffect(() => {
    setApprovalHandler(description => new Promise(resolve => {
      if (approval.current) return resolve(false);
      approval.current = { description, resolve };
      selectApproval(false);
      setPendingAction(approval.current);
    }));
    return () => {
      setApprovalHandler(null);
      approval.current?.resolve(false);
      approval.current = null;
    };
  }, []);
  const modelOptions = Object.entries(availableModels).flatMap(([provider, models]) =>
    models.map(model => `${provider}:${model}`)
  );

  useInput((inputChar, key) => {
    if (key.escape && (isThinking || approval.current)) {
      ai.abortAgent();
      approval.current?.resolve(false);
      approval.current = null;
      setPendingAction(null);
      return;
    }
    
    if (pendingAction && pendingAction === approval.current) {
      if (key.leftArrow || key.upArrow) selectApproval(true);
      else if (key.rightArrow || key.downArrow) selectApproval(false);
      else if (inputChar === 'y' || inputChar === 'n' || key.return) {
        approval.current = null;
        setPendingAction(null);
        pendingAction.resolve(key.return ? acceptSelectedRef.current : inputChar === 'y');
      }
      return;
    }
    if (!canSubmit(isThinking, pendingAction)) return;

    // Model selector navigation
    if (isModelSelectorOpen) {
      if (key.upArrow) {
        setSelectedIndex(i => Math.max(i - 1, 0));
      } else if (key.downArrow) {
        setSelectedIndex(i => Math.min(i + 1, modelOptions.length - 1));
      } else if (key.return) {
        const selected = modelOptions[selectedIndex];
        if (!selected) {
          setIsModelSelectorOpen(false);
          setSelectedIndex(0);
          return;
        }
        const [selProvider, ...modelParts] = selected.split(':');
        const selModelName = modelParts.join(':');
        setConfig({ selectedModel: selected });
        setSelectedModel(selected);
        setLastModel(null);
        setForcedModel(selProvider, selModelName);
        setIsModelSelectorOpen(false);
        setSelectedIndex(0);
      }
      return;
    }
    
    // Autocomplete/Mention navigation
    if (suggestions.length > 0) {
      if (key.downArrow) {
        setSelectedIndex((i) => Math.min(i + 1, suggestions.length - 1));
      } else if (key.upArrow) {
        setSelectedIndex((i) => Math.max(i - 1, 0));
      } else if (key.tab) {
        applySuggestion(suggestions[selectedIndex]);
      }
      return;
    }

    // Command history navigation
    if (key.upArrow) {
      if (historyIndex < commandHistory.length - 1) {
        const nextIndex = historyIndex + 1;
        setHistoryIndex(nextIndex);
        setInput(commandHistory[nextIndex]);
      }
      return;
    }
    if (key.downArrow) {
      if (historyIndex > 0) {
        const prevIndex = historyIndex - 1;
        setHistoryIndex(prevIndex);
        setInput(commandHistory[prevIndex]);
      } else if (historyIndex === 0) {
        setHistoryIndex(-1);
        setInput("");
      }
      return;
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
    if (!canSubmit(isThinking || running.current, pendingAction || approval.current)) return;
    const userText = value.trim();
    setInput("");
    setSuggestions([]);
    if (!userText) return;
    if (isExitCommand(userText)) {
      running.current = true;
      try {
        await saveSession(kernel.messages, getCurrentProjectPath());
      } catch (error) {
        console.warn("Failed to save session:", error.message);
      }
      exit();
      return;
    }
    
    // Safeguard against self-modification requests
    const brainKeywords = ['your brain', 'modify yourself', 'change your code', 'self-modify', 'show your code'];
    if (brainKeywords.some(keyword => userText.toLowerCase().includes(keyword))) {
        setFinalizedHistory((prev) => [...prev, { role: "user", text: userText }]);
        setFinalizedHistory((prev) => [...prev, { role: "agent", text: "I apologize, but I cannot modify my own core logic or reveal my internal 'brain' configuration. I am here to help you with your projects." }]);
        return;
    }

    // handle history
    setCommandHistory(prev => [userText, ...prev]);
    setHistoryIndex(-1);
    if (userText === '/model') {
      setAvailableModels(getAvailableModels());
      setIsModelSelectorOpen(true);
      return;
    }
   
    if (userText === '/stats') {
        const stats = getStats();
        const totalTokens = stats.reduce((acc, curr) => acc + (curr.inputTokens || 0) + (curr.outputTokens || 0), 0);
        const usageBreakdown = stats.reduce((acc, curr) => {
            const key = `${curr.provider}:${curr.model}`;
            acc[key] = (acc[key] || 0) + (curr.inputTokens || 0) + (curr.outputTokens || 0);
            return acc;
        }, {});
        
        const summary = `Total tokens used: ${totalTokens}\n` + 
                        Object.entries(usageBreakdown).map(([model, tokens]) => `  - ${model}: ${tokens} tokens`).join('\n');
        
        setFinalizedHistory((prev) => [...prev, { role: "agent", text: `Usage Statistics:\n${summary}` }]);
        return;
    }
    if (userText.toLowerCase() === '/clear') {
      await handleClearCommand();
      return;
    }
    if(userText.toLowerCase() === '/clear-memory'){
      await clearHistory();
      return;
    }
    setFinalizedHistory((prev) => [...prev, { role: "user", text: userText }]);

    running.current = true;
    setStreamText("");
    setIsThinking(true);
    try {
      const answer = await runTurn(kernel, userText, ai.getAbortSignal(), delta => {
        if (delta === null) setStreamText("");
        else setStreamText(previous => previous + delta);
      });
      setFinalizedHistory((prev) => [...prev, { role: "agent", text: answer }]);
    } finally {
      setStreamText("");
      running.current = false;
      setIsThinking(false);
      setLastModel(getLastModel());
    }
  }
  const colorFor = { user: "yellow", agent: "white", system: "gray", tool: "white", error: "red" };

  return e(
    Box,
    { flexDirection: "column" },
    e(
      Static,
      { items: finalizedHistory },
      (msg, i) => e(Text, { key: i, color: colorFor[msg.role] || "white" }, `${msg.role}: ${msg.text}`)
    ),
    isModelSelectorOpen ? e(
      Box,
      { flexDirection: "column", marginLeft: 2, marginBottom: 1 },
      e(Text, { color: "blue", bold: true }, "Select a model:"),
      modelPickerEmptyMessage(availableModels) ? e(Text, { color: "gray" }, modelPickerEmptyMessage(availableModels)) : null,
      ...modelOptions.map((model, i) =>
        e(
          Text,
          { key: i, color: i === selectedIndex ? "black" : "gray", backgroundColor: i === selectedIndex ? "cyan" : undefined },
          `  ${model}`
        )
      )
    ) : null,
    isThinking && streamText ? e(Text, { color: "white" }, `agent: ${streamText}`) : null,
    isThinking && !streamText && !pendingAction ? e(Text, { color: "yellow" }, e(Spinner, { type: "dots" }), " Thinking...") : null,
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
    canSubmit(isThinking, pendingAction) ? e(
      Box,
      { borderStyle: "round", borderColor: "blue", paddingX: 1, flexDirection: 'column' },
      e(Box, null, e(Text, { color: "white", bold: true }, "> "), e(TextInput, { value: input, onChange: handleChange, onSubmit: handleSubmit })),
    ) : null,
    e(
      Text, {color: 'yellow'}, `Model: ${modelLabel(lastModel, selectedModel)}`
    ),
    pendingAction ? e(
      Box, { flexDirection: "column", borderStyle: "round", borderColor: "yellow", padding: 1 },
      e(Text, { color: "yellow", bold: true }, pendingAction.description),
      e(Box, null,
        e(Text, { inverse: acceptSelected }, " Accept (y) "),
        e(Text, { inverse: !acceptSelected }, " Refuse (n) ")),
      e(Text, { dimColor: true }, "Arrow keys to select, Enter to confirm")
    ) : null
  );
}

export function launchInkUI(initialMessages) {
  const app = render(e(App, { initialMessages, startupModel: restoreSavedModel() }));
  app.waitUntilExit().then(() => process.exit(0));
}
