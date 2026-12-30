import ChatGif from "@/components/ChatGif";
import ChatImage from "@/components/ChatImage";
import MessageInfo from "@/components/MessageInfo";
import UserAvatar from "@/components/UserAvatar";
import VoiceMessage from "@/components/VoiceMessage";
import { formatDay } from "@/lib/format";
import { belongTogether, type Message } from "@/lib/messages";
import { cn } from "@/lib/utils";
import { outbox } from "@/services/outbox";

const dayOf = (timestamp: string) => new Date(timestamp).toDateString();

interface MessageRowProps {
  message: Message;
  previous?: Message;
  next?: Message;
  isOwn: boolean;
  isHighlighted?: boolean;
  // Who wrote it. Only in groups, for messages of others.
  author?: { username: string; avatar?: string };
  menu?: React.ReactNode;
  quote?: React.ReactNode; // The message it replies to
  reactions?: React.ReactNode;
  onButtonGone: () => void; // A button that had the focus disappears
}

// A message in a chat, with the day above the first one of that day
const MessageRow = ({
  message,
  previous,
  next,
  isOwn,
  isHighlighted,
  author,
  menu,
  quote,
  reactions,
  onButtonGone,
}: MessageRowProps) => {
  const startsDay =
    !previous || dayOf(previous.timestamp) !== dayOf(message.timestamp);
  const startsGroup = startsDay || !belongTogether(previous, message);
  const endsGroup =
    !next ||
    dayOf(next.timestamp) !== dayOf(message.timestamp) ||
    !belongTogether(message, next);
  const hasPicture =
    !message.isDeleted && (message.type === "image" || message.type === "gif");
  const pictureInfo = (
    <MessageInfo
      message={message}
      isOwn={isOwn}
      isOnPicture
      className="absolute bottom-2.5 right-2.5"
    />
  );
  // After the text: on its last line if there is room, else below it
  const info = (
    <MessageInfo
      message={message}
      isOwn={isOwn}
      className="float-right -mb-1 ml-3 mt-1.5 not-italic"
    />
  );

  return (
    <li id={`message-${message.id}`} tabIndex={-1} className="outline-none">
      {startsDay && (
        <p className="flex justify-center pb-1 pt-5">
          <span className="rounded-full bg-card px-3 py-1 text-xs font-medium text-muted-foreground shadow-sm">
            {formatDay(message.timestamp)}
          </span>
        </p>
      )}
      <div
        className={cn(
          "flex flex-col",
          isOwn ? "items-end" : "items-start",
          startsGroup ? "mt-3" : "mt-1",
        )}
      >
        {author && (
          <p
            className={cn(
              "mb-1 ml-11 max-w-[75%] truncate text-xs font-semibold text-muted-foreground",
              !startsGroup && "sr-only", // Shown above the first one
            )}
          >
            {author.username}
          </p>
        )}
        <div
          className={cn(
            "group flex w-full items-end gap-1",
            isOwn ? "justify-end" : "justify-start",
          )}
        >
          {isOwn && !message.delivery && menu}
          {author && (
            <div className="mr-1 w-8 shrink-0" aria-hidden>
              {endsGroup && <UserAvatar user={author} size="sm" />}
            </div>
          )}
          <div
            className={cn(
              "relative max-w-[85%] overflow-hidden rounded-2xl ring-highlight transition-shadow duration-500 sm:max-w-[min(70%,42rem)]",
              isHighlighted && "ring-2",
              message.isDeleted
                ? "border bg-transparent text-muted-foreground"
                : isOwn
                  ? "bg-bubble text-bubble-foreground"
                  : "bg-card text-card-foreground shadow-sm",
              // The last bubble of a group points to its sender
              endsGroup && (isOwn ? "rounded-br-md" : "rounded-bl-md"),
              hasPicture && "p-1",
              message.delivery && "opacity-70",
            )}
          >
            {quote && (
              <div className={hasPicture ? "pb-1" : "p-1 pb-0"}>{quote}</div>
            )}
            {message.isDeleted ? (
              <p className="flow-root px-3.5 py-2 text-sm italic">
                Message deleted
                {info}
              </p>
            ) : message.type === "image" ? (
              <ChatImage
                imageUrl={message.imageUrl || message.content}
                caption={message.caption}
                info={info}
                pictureInfo={pictureInfo}
              />
            ) : message.type === "gif" && message.gifUrl ? (
              <ChatGif
                url={message.gifUrl}
                width={message.width}
                height={message.height}
                info={info}
                pictureInfo={pictureInfo}
              />
            ) : message.type === "voice" ? (
              <VoiceMessage
                audioUrl={message.audioUrl || message.content}
                duration={message.duration || 0}
                info={<MessageInfo message={message} isOwn={isOwn} />}
              />
            ) : (
              <p className="flow-root whitespace-pre-wrap break-words px-3.5 py-2 text-[0.9375rem] leading-snug">
                {message.content}
                {info}
              </p>
            )}
          </div>
          {!isOwn && !message.delivery && menu}
        </div>

        {!message.isDeleted && reactions && (
          // Below the bubble, not the picture of its author
          <div className={cn("max-w-[85%]", author && "ml-10")}>
            {reactions}
          </div>
        )}

        {message.delivery === "failed" && (
          <div
            role="alert"
            className="mt-1 flex flex-wrap items-center justify-end gap-x-3 px-1 text-xs text-destructive"
          >
            <span>Not sent. {message.error}</span>
            <button
              type="button"
              className="font-semibold underline underline-offset-2"
              onClick={() => {
                outbox.retry(message.clientId!);
                onButtonGone();
              }}
            >
              Retry
            </button>
            <button
              type="button"
              className="font-semibold underline underline-offset-2"
              onClick={() => {
                outbox.remove(message.clientId!);
                onButtonGone();
              }}
            >
              Delete
            </button>
          </div>
        )}
      </div>
    </li>
  );
};

export default MessageRow;
