import { cn } from '@/shared/utils/cn';
import { Badge } from '@/shared/components/ui/Badge';
import { Button } from '@/shared/components/ui/Button';
import { Sparkles, ArrowUpRight } from 'lucide-react';
import type { Lesson, LessonImpact } from '@/shared/types';

const impactTone: Record<LessonImpact, 'low' | 'medium' | 'high'> = {
  low: 'low',
  medium: 'medium',
  high: 'high',
};

interface LessonCardProps {
  lesson: Lesson;
  projectName?: string;
  onPromote?: (id: string) => void;
  className?: string;
  compact?: boolean;
}

export function LessonCard({
  lesson,
  projectName,
  onPromote,
  className,
  compact,
}: LessonCardProps) {
  return (
    <div
      className={cn(
        'group relative overflow-hidden rounded-xl2 border border-white/10 bg-surface p-5 shadow-soft transition-all hover:shadow-card',
        'before:absolute before:inset-y-0 before:left-0 before:w-1 before:opacity-70',
        lesson.impact === 'high'
          ? 'before:bg-accent-rose'
          : lesson.impact === 'medium'
          ? 'before:bg-accent-amber'
          : 'before:bg-accent-sky',
        className,
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={impactTone[lesson.impact]}>
            {lesson.impact === 'high'
              ? 'High impact'
              : lesson.impact === 'medium'
              ? 'Medium impact'
              : 'Low impact'}
          </Badge>
          {lesson.category ? (
            <Badge variant="muted">{lesson.category}</Badge>
          ) : null}
          {lesson.isInsight ? (
            <Badge variant="success">Promoted to Insight</Badge>
          ) : null}
          {projectName ? (
            <Badge variant="info">{projectName}</Badge>
          ) : null}
        </div>
      </div>

      <h4
        className={cn(
          'mt-3 font-semibold text-ink-900',
          compact ? 'text-sm' : 'text-base',
        )}
      >
        {lesson.title}
      </h4>
      {lesson.description && !compact ? (
        <p className="mt-2 text-sm leading-relaxed text-ink-600">
          {lesson.description}
        </p>
      ) : null}

      <div className="mt-4 flex items-center justify-between">
        <div className="text-xs text-ink-500">
          Captured from project autopsy
        </div>
        {!lesson.isInsight && onPromote ? (
          <Button
            size="sm"
            variant="ghost"
            leftIcon={<Sparkles className="h-3.5 w-3.5" />}
            rightIcon={<ArrowUpRight className="h-3.5 w-3.5" />}
            onClick={() => onPromote(lesson.id)}
          >
            Promote to Insight
          </Button>
        ) : null}
      </div>
    </div>
  );
}
