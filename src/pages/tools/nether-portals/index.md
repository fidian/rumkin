---
layout: "@/layouts/tool-layout.astro"
title: Minecraft Nether Portal Linking
summary: Enter your Overworld and Nether portals to see where each one really leads, why, and where to build a partner so a pair links both ways.
breadcrumbs:
    - name: Rumkin.com
      href: /
    - name: Web-Based Tools
      href: /tools/
---

Nether portals in Minecraft do not remember where they lead. Every time something goes through, the game works out a spot in the other dimension and picks the portal closest to it. Usually that is the one you expect. Put a few portals near each other, though, and you get portals that lead somewhere else, portals that only work in one direction, and portals that go to two different places depending on where you stand. This tool runs the same search the game does for every portal you enter, so you can see exactly what will happen and where to move things so it stops.

It follows **Java Edition**. Bedrock Edition searches differently; see the end of the page.

## Entering Your Portals

Look at the obsidian under the portal's opening, press F3, and read the "Targeted Block" line on the right. Enter the block under one end of the opening and the block under the other end. These are the blocks directly under the purple, not the corners of the frame. For an ordinary portal that is both of them; for a wider one, it is the two at the ends. Change the height if the opening is taller than 3 blocks. You can paste a whole `Targeted Block: 100, 64, -200` line into any of the X, Y, or Z boxes.

Under each portal, "Move or leave out" opens two more controls. The compass moves the whole portal one block north, south, east, or west, and the + and − buttons move it up or down, so you can nudge a portal and watch the links change. North is towards negative Z and east towards positive X, the same as the "Facing" line in F3. Untick "Include in the search" to see how everything links without that portal, as if you had broken it, without having to delete what you typed. "Copy this portal" puts a copy right below it, left out to start with, so you can move the copy, untick the original, tick the copy, and compare the two spots.

Your portals are saved in your browser, so they will still be here next time. Nothing is sent anywhere. If you just want to see what the tool does, load the example: it has a pair that works, a portal whose destination depends on where you stand, two one-way links, and a portal that goes to the wrong place because of a height difference.

<nether-portal-linker></nether-portal-linker>

## How the Game Picks a Portal

I checked each of these rules against the game's own code (Java Edition 26.3), because a lot of the advice out there is from an older version or is somebody's guess.

1. **It starts from where you are, not where the portal is.** At the moment you are sent, the game takes the X and Z of the middle of your feet and divides them by 8 going to the Nether or multiplies them by 8 coming back. Each is rounded down, so 12.9 becomes 12 and -12.1 becomes -13. Y is used as it is. Walking around inside the portal while it swirls changes where you go.
2. **You can stand in more places than the portal's blocks.** Your hitbox is 0.6 blocks wide. Along the opening, the frame stops you, so your feet stay 0.3 blocks in from each side. Across the opening, the game only needs some part of your hitbox inside the portal block's space, so your feet can be almost 0.3 blocks in front of it or behind it. With a two-wide portal at X 800 and 801, your feet can be anywhere from X 800.3 to 801.7.
3. **That is how one portal can lead to two places.** If the range your feet can be in crosses a multiple of 8, the result rounds down differently on each side, and the search starts a block over. Coming back out of the Nether, a two-wide portal can start the search from 168 different Overworld spots, 12 by 14.
4. **It looks for portal blocks in a square.** Going to the Nether, it considers portal blocks up to 16 blocks away in X and in Z. Going to the Overworld, up to 128. That is a square, not a circle, and it covers every height.
5. **Every portal block counts,** not just the bottom of each column. The top of a tall portal can be the part that is closest.
6. **The closest wins, measured in a straight line with Y included.** A portal 3 blocks over and 20 blocks down is 20.2 blocks away and loses to one 10 blocks over at the same height.
7. **A tie goes to the lower block.** If two portal blocks are exactly as close, the lower one wins. If they are also at the same height, the winner depends on the order the game happened to store them in, which you cannot predict, so the tool calls that a tie.
8. **If nothing is in range, a portal gets built.** The game looks for room within 16 blocks of the starting spot, in X and Z at any height, and builds a portal facing the same way as the one you came through. If there is no room at all, it clears a space and puts an obsidian platform between Y 70 and 118 in the Nether, or Y 70 and 310 in the Overworld. Since a built portal can land well off the starting spot, the trip back can find a different portal, which is how most one-way links start.
9. **Nothing is remembered.** Links are not stored anywhere. Building or breaking a portal nearby can change where an old portal goes the next time anyone uses it.

## Why Portals Link Wrong

These are the usual reasons a pair stops working. The tool points out each of them when it sees one.

- **The partner is not where it should be.** The game built it when someone first went through and put it wherever there was room, or the conversion was done by hand. Rebuild it at the spot the tool gives.
- **Height.** The Nether rarely lets you build at the same Y as the Overworld portal, so people build higher or lower. Every block of height difference counts as much as a block sideways. If a portal is closer along the ground and still loses, this is why.
- **Negative coordinates.** Rounding down goes away from zero, so -100 divided by 8 is -12.5, which the game turns into -13, not -12. Working it out by hand often gets this wrong.
- **Overworld portals near each other.** 128 blocks in the Overworld is only 16 in the Nether, so Overworld portals a couple of hundred blocks apart are competing for the same Nether portals. They can still each have their own, as long as each Nether portal is right where it should be.
- **Standing on an edge.** When the standing area crosses a multiple of 8, the search can start from two spots. That only matters when two portals are almost equally far from those spots, but when it does, it decides which one you get. The tool draws the standing area when this happens.
- **The way back is a separate search.** A Nether portal searches a 257 by 257 block square around 8 times its own position, so it can pick some other Overworld portal than the one you came from even when everything looks lined up. This is the classic one-way link: A goes to B, but B goes to C.

## Building Pairs That Work

- Build the Overworld portal first. Then build its Nether partner yourself, exactly where the tool says, before anyone goes through, so the game does not build one for you. If one was already built, break it once yours is lit.
- Keep both floors at the same Y if you can. If the Nether will not let you, the map in a portal's details shows which spots still work at the height you can manage.
- Portals can be close together if their partners are placed precisely. Two Overworld portals 24 blocks apart can each have their own Nether portal, only three blocks apart, but there is almost no room for error. The map shows how much there is.
- A Nether hub, where many Overworld portals lead into one central area, still needs a Nether portal at each Overworld portal's own spot. The hub is just the tunnels that connect them.
- The size and direction of a portal change which of its blocks are closest, so enter the real shape.
- Mobs, minecarts, and boats follow the same rules, but they are a different width than a player, so the edges of where they can be in a portal are a little different.

## Versions and Editions

The rules here are those of Java Edition 26.3. The 16-block search in the Nether has been in place since 1.16.2; before that it was 128 blocks in both dimensions, which is where the old advice to keep Overworld portals 1,024 blocks apart comes from. From 1.16.2 until 1.18.2, distances were measured from the middle of each block instead of its corner ([MC-248225](https://bugs.mojang.com/browse/MC-248225)), which settled near-ties a little differently. Before 1.15, only the bottom block of each portal column was considered.

Bedrock Edition does not follow these rules, and this tool does not model it. Its search reaches 128 blocks in both dimensions ([MCPE-151181](https://bugs.mojang.com/browse/MCPE-151181)), so Bedrock portals compete over a much larger part of the Nether, and the rest of its details are not public.

For more, see the Minecraft Wiki's pages on [Nether portals](https://minecraft.wiki/w/Nether_portal) and its [Nether portal tutorial](https://minecraft.wiki/w/Tutorial:Nether_portals). Parts of the tutorial, such as only the bottom block of a column counting, describe older versions.
