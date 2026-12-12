import { useState } from "react";
import { Smile } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const CATEGORIES = [
  {
    name: "Smileys",
    icon: "😀",
    emojis:
      "😀 😃 😄 😁 😆 😅 🤣 😂 🙂 🙃 😉 😊 😇 🥰 😍 🤩 😘 😗 😚 😙 😋 😛 😜 🤪 😝 🤑 🤗 🤭 🤫 🤔 🤐 🤨 😐 😑 😶 😏 😒 🙄 😬 🤥 😔 😪 🤤 😴 😷 🤒 🤕 🤢 🤮 🤧 🥵 🥶 🥴 😵 🤯 🤠 🥳 😎 🤓 🧐",
  },
  {
    name: "Hearts",
    icon: "❤️",
    emojis: "❤️ 🧡 💛 💚 💙 💜 🖤 🤍 🤎 💔 ❣️ 💕 💞 💓 💗 💖 💘 💝 💟",
  },
  {
    name: "Gestures",
    icon: "👋",
    emojis:
      "👋 🤚 🖐️ ✋ 🖖 👌 🤏 ✌️ 🤞 🤟 🤘 🤙 👈 👉 👆 🖕 👇 ☝️ 👍 👎 ✊ 👊 🤛 🤜 👏 🙌 👐 🤲 🤝 🙏",
  },
  {
    name: "Objects",
    icon: "🎉",
    emojis:
      "🎉 🎊 🎈 🎁 🎀 🎂 🎃 🎄 🎆 🎇 🧨 ✨ 🎋 🎍 🎎 🎏 🎐 🎑 🧧 🎗️ 🎟️ 🎫 🎖️ 🏆 🏅 🥇 🥈 🥉 ⚽ ⚾ 🥎 🏀 🏐 🏈 🏉 🎾",
  },
  {
    name: "Food",
    icon: "🍕",
    emojis:
      "🍎 🍊 🍋 🍌 🍉 🍇 🍓 🍈 🍒 🍑 🥭 ���� 🥥 🥝 🍅 🍆 🥑 🥦 🥬 🥒 🌶️ 🌽 🥕 🧄 🧅 🥔 🍠 🥐 🥖 🍞 🥨 🥯 🧀 🥚 🍳 🧈 🥞 🧇 🥓 🥩 🍗 🍖 🦴 🌭 🍔 🍟 🍕 🌮",
  },
  {
    name: "Symbols",
    icon: "⭐",
    emojis:
      "⭐ 🌟 ✨ 💫 ☀️ 🌙 🌍 🌎 🌏 💥 🔥 💧 🌊 ❄️ ⛄ ☁️ 🌈 ⚡ ☄️ 💎 🔮 💰 💸 💳 💴 💵 💶 💷 🏧 💹 💱 💲 ✅ ❌ ❓",
  },
].map((category) => ({ ...category, emojis: category.emojis.split(" ") }));

interface EmojiPickerProps {
  onEmojiSelect: (emoji: string) => void;
}

const EmojiPicker = ({ onEmojiSelect }: EmojiPickerProps) => {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Add emoji"
          className="shrink-0 text-muted-foreground"
        >
          <Smile />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80 p-2" side="top" align="end">
        <Tabs defaultValue={CATEGORIES[0].name}>
          <TabsList className="flex w-full">
            {CATEGORIES.map(({ name, icon }) => (
              <TabsTrigger
                key={name}
                value={name}
                aria-label={name}
                className="flex-1 px-0"
              >
                {icon}
              </TabsTrigger>
            ))}
          </TabsList>
          {CATEGORIES.map(({ name, emojis }) => (
            <TabsContent
              key={name}
              value={name}
              className="h-56 grid-cols-8 content-start overflow-y-auto data-[state=active]:grid"
            >
              {emojis.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => {
                    onEmojiSelect(emoji);
                    setIsOpen(false);
                  }}
                  className="flex aspect-square items-center justify-center rounded-md text-xl hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                >
                  {emoji}
                </button>
              ))}
            </TabsContent>
          ))}
        </Tabs>
      </PopoverContent>
    </Popover>
  );
};

export default EmojiPicker;
