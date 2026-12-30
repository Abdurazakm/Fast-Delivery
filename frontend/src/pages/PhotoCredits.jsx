import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import Navbar from "../components/Navbar";
import { PHOTO_CREDITS, photoUrl } from "../utils/foodPhotos";

/** The licences of the stand-in food photos require naming their authors. */
export default function PhotoCredits({ user }) {
  return (
    <div className="min-h-screen bg-white text-gray-900">
      <Navbar user={user} />
      <main className="max-w-2xl mx-auto px-4 pt-6 pb-28 sm:pb-12">
        <Link
          to="/menu"
          className="inline-flex items-center gap-1.5 min-h-11 text-sm font-semibold text-gray-700 hover:text-gray-950"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          Menu
        </Link>
        <h1 className="text-2xl font-extrabold mt-2">Photo credits</h1>
        <p className="mt-2 text-gray-700">
          These food photos are free to use. They were cropped and resized, and
          your food may look different.
        </p>
        <ul className="mt-5 divide-y divide-gray-200">
          {PHOTO_CREDITS.map((credit) => (
            <li key={credit.file} className="flex items-center gap-4 py-3">
              <img
                src={photoUrl(credit.file)}
                alt=""
                width="56"
                height="56"
                loading="lazy"
                className="w-14 h-14 rounded-xl object-cover shrink-0"
              />
              <div className="min-w-0 text-sm">
                <p className="font-bold">{credit.food}</p>
                <p className="text-gray-700 wrap-break-word">
                  <a
                    href={credit.source}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-amber-800 underline"
                  >
                    {credit.title}
                  </a>{" "}
                  by {credit.author},{" "}
                  <a
                    href={credit.licenceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-amber-800 underline"
                  >
                    {credit.licence}
                  </a>
                </p>
              </div>
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}
