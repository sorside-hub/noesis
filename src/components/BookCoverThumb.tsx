import React, { useEffect, useState } from 'react';
import { BookOpen } from 'lucide-react';

interface BookCoverThumbProps {
  coverUrl?: string;
  title?: string;
  author?: string;
  size?: 'xs' | 'sm' | 'md' | 'shelf' | 'fill';
  className?: string;
}

export const BookCoverThumb: React.FC<BookCoverThumbProps> = ({
  coverUrl,
  title,
  author,
  size = 'shelf',
  className = '',
}) => {
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [coverUrl]);

  const showImg = Boolean(coverUrl && coverUrl.trim().length > 0 && !hasError);

  const sizeClass =
    size === 'xs'
      ? 'w-8 h-12 rounded-md'
      : size === 'sm'
      ? 'w-14 h-21 rounded-lg'
      : size === 'md'
      ? 'w-16 h-24 rounded-xl'
      : size === 'fill'
      ? 'w-full h-full rounded-lg sm:rounded-xl'
      : 'w-full aspect-[2/3] rounded-xl';

  return (
    <div
      className={`relative overflow-hidden border border-[#E8E2D8] dark:border-[#332F2C] bg-[#F5EFEB] dark:bg-[#252220] shrink-0 select-none ${sizeClass} ${className}`}
    >
      {showImg ? (
        <img
          src={coverUrl!.trim()}
          alt={title ? `Sampul buku ${title}` : 'Sampul buku'}
          referrerPolicy="no-referrer"
          loading="lazy"
          draggable={false}
          onError={() => setHasError(true)}
          className="w-full h-full object-cover pointer-events-none select-none"
        />
      ) : (
        <div className="w-full h-full flex flex-col justify-between p-2.5 sm:p-3 bg-gradient-to-br from-[#F5EFEB] via-[#EFE7DF] to-[#E6DDD3] dark:from-[#262321] dark:via-[#201D1B] dark:to-[#181615] relative">
          {/* Subtle spine crease */}
          <div className="absolute inset-y-0 left-1.5 w-px bg-[#D6CEBE]/70 dark:bg-[#3A3532]/80 pointer-events-none" />
          <div className="pl-1.5 flex items-center justify-between">
            <BookOpen
              size={size === 'xs' ? 12 : size === 'sm' ? 14 : 16}
              className="text-[#9A3412]/70 dark:text-[#EA580C]/80"
            />
          </div>
          {size !== 'xs' && (
            <div className="pl-1.5 space-y-1 min-w-0">
              <p
                className={`font-serif font-medium text-[#221F1D] dark:text-[#EDE8E1] leading-tight line-clamp-3 ${
                  size === 'shelf' ? 'text-xs sm:text-sm' : 'text-[10px]'
                }`}
              >
                {title?.trim() || 'Buku Tanpa Judul'}
              </p>
              {author?.trim() && (
                <p
                  className={`text-[#6B635B] dark:text-[#A8A196] truncate ${
                    size === 'shelf' ? 'text-[10px] sm:text-[11px]' : 'text-[9px]'
                  }`}
                >
                  {author.trim()}
                </p>
              )}
            </div>
          )}
        </div>
      )}
      {/* Subtle glossy/paper spine highlight */}
      <div className="pointer-events-none absolute inset-y-0 left-0 w-1.5 bg-gradient-to-r from-black/10 to-transparent dark:from-black/25" />
    </div>
  );
};
