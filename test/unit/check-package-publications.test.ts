import { describe, expect, it, vi } from 'vitest';
import {
	publicationState,
	reconcilePublication,
} from '../../scripts/check-package-publications.mjs';

const target = {
	name: '@kjanat/actions-shells',
	version: '0.4.0',
	integrity: 'sha512-expected',
	channel: 'latest',
	registry: 'https://registry.npmjs.org',
};

function packument(tag?: string, integrity = target.integrity) {
	return {
		versions: { [target.version]: { dist: { integrity } } },
		'dist-tags': tag === undefined ? {} : { latest: tag },
	};
}

describe('release registry recovery', () => {
	it.each([undefined, '0.3.9'])(
		'restores a missing or older tag (%s) without republishing',
		async (tag) => {
			const read = vi.fn()
				.mockResolvedValueOnce(publicationState(packument(tag), target))
				.mockResolvedValueOnce(publicationState(packument(tag), target))
				.mockResolvedValueOnce(
					publicationState(packument(target.version), target),
				);
			const move = vi.fn();
			const wait = vi.fn(async () => {});
			await expect(reconcilePublication(target, read, move, wait)).resolves
				.toBe('published');
			expect(move).toHaveBeenCalledOnce();
			expect(wait).toHaveBeenCalledOnce();
		},
	);

	it('preflights all statuses without writing', async () => {
		const read = async () => publicationState(packument(), target);
		const move = vi.fn();
		await expect(reconcilePublication(target, read, move, vi.fn(), false))
			.resolves.toBe('repair-tag');
		expect(move).not.toHaveBeenCalled();
	});

	it.each([packument('0.5.0'), {
		versions: {},
		'dist-tags': { latest: '0.5.0' },
	}])(
		'refuses to roll back a newer tag, even with no archive',
		async (metadata) => {
			const move = vi.fn();
			await expect(
				reconcilePublication(
					target,
					async () => publicationState(metadata, target),
					move,
					vi.fn(),
				),
			)
				.rejects.toThrow('backwards');
			expect(move).not.toHaveBeenCalled();
		},
	);

	it('uses SemVer rather than lexical ordering for prereleases', () => {
		const prerelease = { ...target, version: '0.4.0-rc.2' };
		const probe = (tag: string) =>
			publicationState(
				{ versions: {}, 'dist-tags': { latest: tag } },
				prerelease,
			).tag;
		expect(probe('0.4.0-rc.10')).toBe('newer');
		expect(probe('0.4.0-rc.2.1')).toBe('newer');
		expect(probe('0.4.0')).toBe('newer');
		expect(probe('0.4.0-rc')).toBe('older');
		expect(probe('0.4.0-rc.1')).toBe('older');
	});

	it('refuses mismatched bytes even if the tag is right', () => {
		expect(() =>
			publicationState(packument(target.version, 'sha512-other'), target)
		).toThrow('differs');
	});

	it('keeps new package and new version publication paths distinct', () => {
		expect(publicationState(null, target).archive).toBe('missing-package');
		expect(publicationState({ versions: {} }, target).archive).toBe(
			'missing-version',
		);
	});

	it('does not claim success if the tag write cannot be verified', async () => {
		const read = async () => publicationState(packument('0.3.9'), target);
		await expect(reconcilePublication(target, read, vi.fn(), vi.fn())).rejects
			.toThrow('Could not verify');
	});
});
