import type { NovelStoryboardScene, NovelCharacter } from "../../../types/novel";

interface SceneDetailSidebarProps {
  scene: NovelStoryboardScene | null;
  characters: NovelCharacter[];
  isOpen: boolean;
  onClose: () => void;
  onSave: (sceneId: string, updates: Partial<NovelStoryboardScene>) => void;
}

export default function SceneDetailSidebar({
  scene,
  characters,
  isOpen,
  onClose,
  onSave,
}: SceneDetailSidebarProps) {
  // Placeholder - will be implemented in Task 6
  return null;
}