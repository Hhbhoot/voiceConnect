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
      "🍎 🍊 🍋 🍌 🍉 🍇 🍓 🍈 🍒 🍑 🥭 🍍 🥥 🥝 🍅 🍆 🥑 🥦 🥬 🥒 🌶️ 🌽 🥕 🧄 🧅 🥔 🍠 🥐 🥖 🍞 🥨 🥯 🧀 🥚 🍳 🧈 🥞 🧇 🥓 🥩 🍗 🍖 🦴 🌭 🍔 🍟 🍕 🌮",
  },
  {
    name: "Symbols",
    icon: "⭐",
    emojis:
      "⭐ 🌟 ✨ 💫 ☀️ 🌙 🌍 🌎 🌏 💥 🔥 💧 🌊 ❄️ ⛄ ☁️ 🌈 ⚡ ☄️ 💎 🔮 💰 💸 💳 💴 💵 💶 💷 🏧 💹 💱 💲 ✅ ❌ ❓",
  },
].map((category) => ({ ...category, emojis: category.emojis.split(" ") }));

interface EmojiGridProps {
  onSelect: (emoji: string) => void;
}

const EmojiGrid = ({ onSelect }: EmojiGridProps) => (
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
        className="h-[min(14rem,45dvh)] grid-cols-[repeat(auto-fill,minmax(max(2rem,12.5%),1fr))] content-start overflow-y-auto data-[state=active]:grid"
      >
        {emojis.map((emoji) => (
          <button
            key={emoji}
            type="button"
            onClick={() => onSelect(emoji)}
            className="flex aspect-square items-center justify-center rounded-md text-xl hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
          >
            {emoji}
          </button>
        ))}
      </TabsContent>
    ))}
  </Tabs>
);

export default EmojiGrid;
