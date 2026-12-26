[![Home page of isteyak.com in its orange Overdrive theme](assets/images/readme-banner.webp)](https://www.isteyak.com)

# Isteyak's Web Portfolio

My personal site: projects, research, experience, a blog, and a few browser games.

**Live site: [www.isteyak.com](https://www.isteyak.com)**

It is plain HTML, CSS and JavaScript with no build step, hosted on GitHub Pages. Four small Cloudflare Workers handle the parts a static site can't do.

## Pages

| Page | What it is |
| --- | --- |
| [Home](https://www.isteyak.com) | Experience, research, projects, skills and contact, plus an AI chatbot and two colour themes |
| [Blog](https://www.isteyak.com/blogs) | Posts written in Notion and shown in the site's own design |
| [Portal Flight](https://www.isteyak.com/drone) | A 3D drone game you can steer with the keyboard, the mouse or your head |
| [Pixel Café](https://www.isteyak.com/cafe) | A small 3D café with an arcade game inside |
| [Bat Solves Code](https://www.isteyak.com/bat) | A bat works through a coding problem while you watch its brain activity |

## Highlights

- **Head-tracking controls.** Portal Flight reads your head position from the webcam with MediaPipe Face Landmarker, running in a Web Worker so the game stays smooth. Dark frames are cleaned up and brightened first, so it also works in dim rooms. The video is processed on your device and is never recorded or uploaded.
- **Daily leaderboard.** The top 10 scores of the day are kept and then erased at midnight, Toronto time.
- **AI chatbot.** It answers questions using only the text on the site. If the AI can't be reached, it falls back to built-in answers.
- **Notion-powered blog.** New posts and edits in Notion show up on the site within a couple of minutes, with no deploy.
- **Location touches.** A few details change with the visitor's approximate location, such as a winter edition of Portal Flight near the CUSEC 2027 venue. The browser never asks for location permission, and the location is not stored.

## Built with

- **Front end:** HTML, CSS, JavaScript, [Three.js](https://threejs.org), [particles.js](https://vincentgarreau.com/particles.js/), [MediaPipe](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker)
- **Back end:** [Cloudflare Workers](https://workers.cloudflare.com), Workers AI, Durable Objects
- **Hosting:** GitHub Pages

## Run it locally

You need Python, or any other static file server.

```sh
git clone https://github.com/Isteyak12/my-web-portfolio.git
cd my-web-portfolio
python -m http.server 8000
```

Then open <http://localhost:8000>. GitHub Pages serves clean addresses such as `/blogs`, but Python's server needs the full file name, for example <http://localhost:8000/blogs.html>.

### Workers (optional)

On localhost the site talks to local copies of the Workers. Without them the pages still open, but the blog posts, the leaderboard and the chatbot's AI answers won't load.

| Folder | What it does | Local port |
| --- | --- | --- |
| [`worker/`](worker/README.md) | Chatbot answers, using Workers AI | 8787 |
| `geo-api/` | Turns the visitor's approximate location into yes/no answers | 8789 |
| `leaderboard-api/` | Daily scores for Portal Flight | 8790 |
| `blog-api/` | Reads the public Notion blog and returns it as JSON | 8791 |

To start one, use its folder and port from the table. You need [Node.js](https://nodejs.org):

```sh
cd blog-api
npx wrangler dev --port 8791
```

`npx wrangler deploy` in the same folder publishes it to your own Cloudflare account. If you do that, change the `workers.dev` addresses in `assets/js/` and the allowed origins and Notion page in the Workers to your own.

## Project structure

```plaintext
my-web-portfolio/
├── index.html          home page
├── blogs.html          blog
├── drone.html          Portal Flight
├── cafe.html           Pixel Café
├── bat.html            Bat Solves Code
├── assets/
│   ├── css/            one stylesheet per page, plus the Overdrive theme
│   ├── js/             page scripts and games
│   └── images/
├── worker/             chatbot Worker
├── geo-api/            location Worker
├── leaderboard-api/    leaderboard Worker
└── blog-api/           blog Worker
```

## License

The code is licensed under the [MIT License](LICENSE). My photos, resume and written content, and any third-party assets such as the 3D models, are not covered by it.

## Contact

- **Website:** [www.isteyak.com](https://www.isteyak.com/#contact)
- **LinkedIn:** [linkedin.com/in/isteyak](https://www.linkedin.com/in/isteyak/)
- **GitHub:** [github.com/Isteyak12](https://github.com/Isteyak12)
