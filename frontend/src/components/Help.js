import React from 'react';
import { navigate, paths } from '../utils/router';

// A short guide to Second Helpings, told in rhyme for young cooks, with plain
// steps for grown-ups where it matters (the import bookmark).
function Verse({ children }) {
  return <p className="help-verse">{children}</p>;
}

function Help() {
  return (
    <article className="recipe-detail help-page">
      <h2>How Second Helpings Works</h2>
      <p className="help-subtitle">(A Rhyme for Young Cooks, and the Grown-Ups Who Cook With Them)</p>

      <section aria-labelledby="help-welcome">
        <h3 id="help-welcome">Hello, Come In!</h3>
        <Verse>
          Hello there, hello! Come in, pull up a seat.<br />
          This is Second Helpings, where families eat!<br />
          We keep all our recipes, old ones and new,<br />
          from Grandma, from Grandpa, from Auntie, from you!
        </Verse>
      </section>

      <section aria-labelledby="help-views">
        <h3 id="help-views">Two Ways to Look</h3>
        <Verse>
          There's a switch at the top. You can choose as you please!<br />
          <strong>À la carte</strong> is a list you can search through with ease.<br />
          Or pick <strong>Family Style</strong> for a box made of wood,<br />
          full of cards and dividers, all filed as they should.
        </Verse>
        <Verse>
          Click a box and it opens! Dividers inside!<br />
          Pull one out, pick a card, and it slides out with pride.<br />
          Press <strong>Next</strong> for the next one, press <strong>Back</strong> to go back,<br />
          and the <kbd>Esc</kbd> key will pop you back up the stack.
        </Verse>
        <Verse>
          Too loopy to read when it's curly and small?<br />
          Press <strong>Easy-to-read</strong>, and it's big for you all!
        </Verse>
      </section>

      <section aria-labelledby="help-adding">
        <h3 id="help-adding">Putting Recipes In</h3>
        <Verse>
          To add a new recipe, press <strong>+ Add</strong>, the red one.<br />
          Type it in, line by line, and then, hooray, it's done!<br />
          Or <strong>Import</strong> it in from a link or a file,<br />
          and it fills itself out in a jiffy-quick style.
        </Verse>
      </section>

      <section aria-labelledby="help-bookmark">
        <h3 id="help-bookmark">The Bookmark That Brings Recipes Home</h3>
        <Verse>
          But some websites say <em>“NO! Robots, shoo! Go away!”</em><br />
          and they won't share their recipes with us that way.<br />
          So we made you a bookmark, a helpful small thing,<br />
          that sits in your browser as proud as a king.
        </Verse>
        <Verse>
          When you find a fine recipe, yummy and true,<br />
          just click on that bookmark. Here's what it will do:<br />
          It reads the recipe right off of your screen,<br />
          and it zips it to us, nice and tidy and clean!
        </Verse>
        <Verse>
          Then you look it all over, you pick the right place,<br />
          and you press the <strong>Save</strong> button, with jam on your face!
        </Verse>

        <div className="help-grownups">
          <h4>For grown-ups: setting up the bookmark</h4>
          <ol>
            <li>
              Go to <button type="button" className="link-button" onClick={() => navigate(paths.import())}>Import</button> and
              find <strong>Save to Second Helpings</strong> at the bottom.
            </li>
            <li>Drag that button onto your browser's bookmarks bar. You only do this once.</li>
            <li>Open a recipe on any site (NYT Cooking, for example), signed in as you normally are.</li>
            <li>Click the bookmark. Second Helpings opens in a new tab with the recipe filled in.</li>
            <li>Check it, choose a category, and press <strong>Save Recipe</strong>.</li>
          </ol>
          <p>
            <strong>iPhone or iPad:</strong> Safari can't drag bookmarks. On the Import screen, open
            “On an iPhone or iPad”, copy the bookmark text, then bookmark any page and replace that bookmark's
            address with the copied text.
          </p>
          <p>
            The bookmark only reads the page already on your screen. It doesn't log in anywhere or fetch
            anything on its own.
          </p>
        </div>
      </section>

      <section aria-labelledby="help-more">
        <h3 id="help-more">And a Few Other Things</h3>
        <Verse>
          Put recipes on <strong>This week</strong> for the meals that you'll make,<br />
          and the <strong>Shopping list</strong> knows what to buy and to take.<br />
          Your name's in <strong>Profile</strong>, up top on the right,<br />
          where you change your password (keep it hidden from sight!).
        </Verse>
        <Verse>
          Now go cook something good, something sweet, something neat,<br />
          and save it in here, so the next folks can eat!
        </Verse>
      </section>
    </article>
  );
}

export default Help;
