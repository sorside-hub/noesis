import type {
  AiProviderId,
  AiModelTarget,
  AiFallbackTarget,
  AiRoutingConfig,
  AiProviderHealthMap,
  AiHealthStatus,
} from '../../shared/aiProviders';

export type {
  AiProviderId,
  AiModelTarget,
  AiFallbackTarget,
  AiRoutingConfig,
  AiProviderHealthMap,
  AiHealthStatus,
};

export type ViewMode =
  | 'fragments'
  | 'capture'
  | 'library'
  | 'editor'
  | 'discover'
  | 'projects'
  | 'settings';

export type ThemePreference = 'light' | 'dark' | 'system';

export type FragmentType = 'thought' | 'reference' | 'idea';
export type RelicType = FragmentType;

export type ManualNoteType = 'reference' | 'thought' | 'idea';
export type NoteType = ManualNoteType | 'synthesis';

export type StreamFilter = 'all' | 'favorites' | 'archived';

export type BookReadStatus = 'want' | 'reading' | 'finished';

export interface BookMeta {
  bookTitle?: string;
  author?: string;
  coverUrl?: string;
  readStatus?: BookReadStatus;
}

export interface Note {
  id: string;
  title: string;
  content: string; // HTML formatted for Tiptap
  excerpt: string;
  type: NoteType;
  tags: string[];
  source?: string;
  bookMeta?: BookMeta;
  favorite: boolean;
  archived: boolean;
  relatedNoteIds: string[];
  createdAt: string;
  updatedAt: string;
  embeddedAt?: string;
  excludeFromEmbed?: boolean;
}

export interface Fragment {
  id: string;
  type: FragmentType;
  title: string;
  content: string;
  tags: string[];
  date: string;
  source?: string;
  starred?: boolean;
  embeddedAt?: string;
  updatedAt?: string;
}

export type Relic = Fragment;

export type ProjectStatus = 'draft' | 'active' | 'review' | 'completed' | 'archived';

export type ProjectWritingMode = 'single' | 'structured';

export interface Milestone {
  id: string;
  title: string;
  completed: boolean;
}

export interface ProjectSection {
  id: string;
  title: string;
  content: string; // HTML from Tiptap
  status: 'draft' | 'done';
  order: number;
  updatedAt: string;
}

export interface Project {
  id: string;
  title: string;
  description: string;
  mode?: ProjectWritingMode;
  status: ProjectStatus;
  progress: number;
  enableWordGoal?: boolean;
  targetWordCount: number;
  currentWordCount: number;
  deadline?: string;
  noteIds: string[];
  fragmentIds: string[];
  sections: ProjectSection[];
  milestones: Milestone[];
  createdAt?: string;
  updatedAt: string;
}

// ============================================================================
// DISCOVER & SYNTHESIS TYPES
// ============================================================================

export type DiscoverItemKind = 'note' | 'fragment';

export interface DiscoverSourceItem {
  id: string;
  kind: DiscoverItemKind;
  title: string;
  type: NoteType | FragmentType;
  content: string;
  excerpt: string;
  tags: string[];
  source?: string;
  date: string;
  relatedNoteIds?: string[];
  similarity?: number;
}

export type SynthesisStyle = 'structured' | 'essay' | 'brief';

export interface AiProcessStep {
  step: number;
  label: string;
  provider?: AiProviderId;
  model?: string;
  role?: 'primary' | 'fallback' | 'wait';
  status: 'success' | 'failed' | 'waiting';
  detail?: string;
  durationMs?: number;
}

export interface AiExecutionTrace {
  primaryProvider?: AiProviderId;
  primaryModel: string;
  fallbackProvider?: AiProviderId;
  fallbackModel: string;
  providerUsed?: AiProviderId;
  modelUsed: string;
  fallbackUsed: boolean;
  retriedPrimary: boolean;
  totalDurationMs: number;
  steps: AiProcessStep[];
}

export interface SynthesisResult {
  title: string;
  summary: string;
  htmlContent: string;
  suggestedTags: string[];
  synthesisNotes: string;
  providerUsed?: AiProviderId;
  modelUsed?: string;
  fallbackUsed?: boolean;
  aiTrace?: AiExecutionTrace;
}

export type ConnectionRelationshipType =
  | 'complementary'
  | 'expanding'
  | 'contrasting'
  | 'foundational'
  | 'loose';

export interface ConnectionAnalysis {
  relationshipType: ConnectionRelationshipType;
  similaritySummary: string;
  connectionInsight: string;
  synthesisPotential: string;
  providerUsed?: AiProviderId;
  modelUsed?: string;
  fallbackUsed?: boolean;
  aiTrace?: AiExecutionTrace;
}

export interface ConnectionCandidate {
  pairKey: string;
  itemA: DiscoverSourceItem;
  itemB: DiscoverSourceItem;
  score: number;
  basis: 'vector' | 'semantic-keyword';
}

export interface TopicClusterCandidate {
  id: string;
  anchorTitle: string;
  items: DiscoverSourceItem[];
  avgScore: number;
  basis: 'vector' | 'semantic-keyword';
}

export interface TopicClusterSummary {
  themeTitle: string;
  themeDescription: string;
  keyAngles: string[];
  providerUsed?: AiProviderId;
  modelUsed?: string;
  fallbackUsed?: boolean;
  aiTrace?: AiExecutionTrace;
}

export type DiscoverConnectionStatus = 'pending' | 'approved' | 'dismissed';

export interface DiscoverConnectionRecord {
  pairKey: string;
  itemAId: string;
  itemAKind: DiscoverItemKind;
  itemBId: string;
  itemBKind: DiscoverItemKind;
  status: DiscoverConnectionStatus;
  analysis?: ConnectionAnalysis;
  updatedAt: string;
}

export interface TagSuggestionResult {
  suggestedTags: string[];
  reasoning?: string;
  sampled?: boolean;
  contentLength?: number;
  providerUsed?: AiProviderId;
  modelUsed?: string;
  fallbackUsed?: boolean;
  aiTrace?: AiExecutionTrace;
}

export type WritingAssistMode = 'selection' | 'cursor';

export type WritingAssistAction =
  | 'polish'
  | 'shorten'
  | 'expand'
  | 'bullets'
  | 'critique'
  | 'continue'
  | 'ideas'
  | 'summarize'
  | 'custom';

export interface WritingAssistResult {
  resultHtml: string;
  plainText: string;
  summaryNote?: string;
  isAdvisoryOnly?: boolean;
  providerUsed?: AiProviderId;
  modelUsed?: string;
  fallbackUsed?: boolean;
  aiTrace?: AiExecutionTrace;
}

export interface ProjectOutlineSectionSuggestion {
  title: string;
  summary: string;
  materialRefs: string[];
}

export interface ProjectOutlineResult {
  strategyNote: string;
  sections: ProjectOutlineSectionSuggestion[];
  providerUsed?: AiProviderId;
  modelUsed?: string;
  fallbackUsed?: boolean;
  aiTrace?: AiExecutionTrace;
}

export interface CopilotContextAttachment {
  id: string;
  kind: 'note' | 'fragment';
  title: string;
  type?: string;
  content: string;
}

export interface CopilotChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
  attachedTitles?: string[];
  providerUsed?: AiProviderId;
  modelUsed?: string;
  fallbackUsed?: boolean;
  aiTrace?: AiExecutionTrace;
}

export interface AskNoesisResult {
  reply: string;
  providerUsed?: AiProviderId;
  modelUsed?: string;
  fallbackUsed?: boolean;
  aiTrace?: AiExecutionTrace;
}

