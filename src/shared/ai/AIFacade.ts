import type {
  Blocker,
  Capture,
  Finding,
  Project,
  Requirement,
  ScreenshotCard,
  Task,
} from '../types';
import { AutopsyDelta, AIProvider, DemoAIProvider, ExtractResult } from './providers/DemoAIProvider';

/**
 * Single entry point to the AI backend.
 *
 * The default backend is {@link DemoAIProvider}, a local rule engine — nothing
 * leaves the machine. To plug in a real model, implement `AIProvider` and call
 * `AIFacade.setProvider(...)` once at startup.
 */
class AIFacadeImpl {
  private static instance: AIFacadeImpl | null = null;
  private provider: AIProvider;

  private constructor(initial?: AIProvider) {
    this.provider = initial ?? new DemoAIProvider();
  }

  static getInstance(): AIFacadeImpl {
    if (!AIFacadeImpl.instance) {
      AIFacadeImpl.instance = new AIFacadeImpl();
    }
    return AIFacadeImpl.instance;
  }

  /** Replaces the active backend. Pass `null` to restore the demo engine. */
  static setProvider(provider: AIProvider | null): void {
    AIFacadeImpl.getInstance().provider = provider ?? new DemoAIProvider();
  }

  static getProvider(): AIProvider {
    return AIFacadeImpl.getInstance().provider;
  }

  /**
   * Parses free text (and optional image URLs) into structured work items.
   *
   * The returned shape is deliberately assignable to `Capture`, so MessMap can
   * do `addCapture({ ...extracted, projectId })`.
   */
  static extractFromText(
    text: string,
    imageUrls: string[] = [],
    projectName?: string,
    projectId?: string,
  ): Promise<ExtractResult> {
    return AIFacadeImpl.getProvider().extractFromText(text, imageUrls, projectName, projectId);
  }

  static scanRequirements(requirements: Requirement[], projectId?: string): Promise<Finding[]> {
    return AIFacadeImpl.getProvider().scanRequirements(requirements, projectId);
  }

  static autopsyProject(
    project: Project,
    tasks: Task[],
    requirements: Requirement[],
    blockers: Blocker[],
    captures: Capture[],
  ): Promise<AutopsyDelta> {
    return AIFacadeImpl.getProvider().autopsyProject(
      project,
      tasks,
      requirements,
      blockers,
      captures,
    );
  }

  static parseScreenshot(
    image: unknown,
    projectId?: string,
    captureId?: string,
  ): Promise<ScreenshotCard[]> {
    return AIFacadeImpl.getProvider().parseScreenshot(image, projectId, captureId);
  }
}

/** Instance form, for call sites that prefer `AIFacade.getInstance().x()`. */
export const AIFacade = AIFacadeImpl;

export { DemoAIProvider };
export type { ExtractResult, AutopsyDelta, AIProvider };
export type { AutopsyResult } from '../types';
