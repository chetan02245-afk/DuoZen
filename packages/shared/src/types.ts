export type UserStatus = 'online' | 'offline';
export type ThemePreference = 'dark' | 'light' | 'neon' | 'ocean';
export type LanguagePreference = 'en' | 'hi';

export interface UserPreferences {
  theme: ThemePreference;
  lang: LanguagePreference;
  notif: boolean;
}

export interface UserProfile {
  id: string;
  email: string;
  displayName: string;
  profilePicUrl: string | null;
  status: UserStatus;
  preferences: UserPreferences;
  createdAt: string;
  updatedAt: string;
}

export type DuoStatus = 'pending' | 'active' | 'blocked' | 'disconnected';
export type ConnectionType =
  | 'friends'
  | 'best_friends'
  | 'couples'
  | 'siblings'
  | 'long_distance'
  | 'other';

export interface DuoPartnerSummary {
  id: string;
  displayName: string;
  profilePicUrl: string | null;
  status: UserStatus;
}

export interface DuoConnectionDTO {
  id: string;
  user1Id: string;
  user2Id: string;
  status: DuoStatus;
  connectionType: ConnectionType;
  partner: DuoPartnerSummary;
  streakCount: number;
  lastDailyDate: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface InvitationDTO {
  id: string;
  code: string;
  createdBy: string;
  expiresAt: string;
  used: boolean;
  usedBy: string | null;
}

export type GameType =
  | 'this_or_that'
  | 'know_me_better'
  | 'whos_more_likely'
  | 'beyond_small_talk'
  | 'daily_drop';

export type GameSessionStatus = 'active' | 'completed' | 'abandoned';

export interface QuestionDTO {
  id: string;
  gameType: GameType;
  text: string;
  options: string[] | null;
  category: string;
  sensitivity: number;
  lang: LanguagePreference;
  isPremium?: boolean;
  packId?: string | null;
}

export interface RevealedAnswerDTO {
  userId: string;
  displayName: string;
  questionId: string;
  answer: string;
  submittedAt: string;
  score?: number | null;
  reaction?: string | null;
}

export interface KnowMeBetterRoundRole {
  subjectUserId: string;
  predictorUserId: string;
}

export interface GameSessionStateDTO {
  id: string;
  duoId: string;
  gameType: GameType;
  status: GameSessionStatus;
  currentQIndex: number;
  questions: QuestionDTO[];
  revealed: boolean;
  mySubmittedQuestionIds: string[];
  partnerSubmittedQuestionIds: string[];
  revealedAnswers: Record<string, RevealedAnswerDTO[]>;
  matchCount: number;
  totalQuestions: number;
  knowMeBetterRole?: KnowMeBetterRoundRole | null;
  scoreTotal?: number;
  createdAt: string;
  updatedAt: string;
}

export interface DailyActivityDTO {
  id: string;
  date: string;
  question: QuestionDTO;
  sessionId: string | null;
  myAnswer: string | null;
  partnerAnswer: string | null;
  partnerSubmitted: boolean;
  revealed: boolean;
  streakCount: number;
}

export interface SocketReactionPayload {
  sessionId: string;
  duoId: string;
  fromUserId: string;
  emoji: string;
  questionId?: string;
  sentAt: string;
}

export interface SocketTypingPayload {
  sessionId: string;
  userId: string;
  isTyping: boolean;
}

export interface ChatMessageDTO {
  id: string;
  duoId: string;
  senderId: string;
  senderName: string;
  content: string;
  reaction: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface SocketChatTypingPayload {
  duoId: string;
  userId: string;
  isTyping: boolean;
}

