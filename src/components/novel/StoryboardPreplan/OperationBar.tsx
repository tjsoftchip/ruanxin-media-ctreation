import React from "react";

interface OperationBarProps {
  onGenerate: (chapterId: string) => void;
  onAddScene: (chapterId: string) => void;
  generating: string | null;
}

export default function OperationBar({ onGenerate, onAddScene, generating }: OperationBarProps) {
  // Placeholder - will be implemented later
  return null;
}