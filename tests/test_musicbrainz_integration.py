import unittest
import uuid
import music_brainz_integration


class TestMusicBrainzIntegration(unittest.TestCase):
    def test_get_release_info(self):
        _uuid = uuid.UUID("a725b29612814f4ba21f1979a6ee40b9")

        pale_horses = music_brainz_integration.get_release_information(_uuid)

        pass

    def test_get_cover_art(self):
        _uuid = uuid.UUID("a725b29612814f4ba21f1979a6ee40b9")


        response = music_brainz_integration.get_cover_art(str(_uuid))

        pass

if __name__ == '__main__':
    unittest.main()
