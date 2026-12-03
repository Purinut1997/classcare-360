import { CuteCareyAvatar } from '../support/CuteCareyAvatar';

export function QuizCarey({ celebrating = false, size = 72 }: { celebrating?: boolean; size?: number }) {
  return (
    <div aria-hidden="true" className="quiz-carey relative mx-auto grid w-max place-items-center">
      {celebrating && (
        <div className="pointer-events-none absolute inset-0">
          {[0, 1, 2, 3, 4].map((piece) => <span key={piece} className="quiz-confetti absolute left-1/2 top-1/2 h-2 w-2 rounded-sm" />)}
        </div>
      )}
      <CuteCareyAvatar type="shiba" size={size} animate={false} className="quiz-carey-pop relative" />
    </div>
  );
}
